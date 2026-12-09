import { useEffect, useState } from 'react'
import { hasDirectMotion, startDirectMotion } from './directMotion'
import type { MotionState } from './types'

type Sample = { time: number; axes: (number | null)[] }
type MotionApi = typeof DeviceMotionEvent & { requestPermission?: () => Promise<string> }
type CadenceReading = { rpm: number | null; signal: MotionState }
type CadenceTracker = CadenceReading & {
  pendingJump: number
  pendingCount?: number
  lastTrackedAt?: number
  targetRpm?: number
  slowingUntil?: number
}
type CadenceCandidate = { rpm: number; score: number; axis: number }

const windowsMs = [2650, 3650, 4300, 4900, 5700]
const recoveryWindowsMs = [2150, 2850, 3550, 4250, 4900, 5700]
const updateMs = 350
const stepMs = 20
const minLag = 20
const maxLag = 110
const stillnessMs = 4700
const movingStillnessMs = 6500
const movingStopMs = 8500
const cadenceHoldMs = 9000
const historyMs = 6900
const rotationAxis = (axis: number) => axis >= 3 && axis < 6

function rms(values: number[]) {
  return Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / values.length)
}

function correlation(signal: number[], lag: number, from = lag) {
  let dot = 0
  let left = 0
  let right = 0
  for (let i = from; i < signal.length; i++) {
    const a = signal[i]
    const b = signal[i - lag]
    const weight = 1 + 2 * i / signal.length
    dot += weight * a * b
    left += weight * a * a
    right += weight * b * b
  }
  return left && right ? dot / Math.sqrt(left * right) : 0
}

function estimateWindow(samples: Sample[], prior: number | null, recovery: boolean): CadenceCandidate[] {
  if (samples.length < 24) return []
  const first = samples[0].time
  const end = samples[samples.length - 1].time
  if (end - first < (recovery ? recoveryWindowsMs[0] : windowsMs[0]) - 150) return []

  // Interpolate at equal time steps so dropped events do not shift cadence.
  const axes: (number | null)[][] = Array.from({ length: samples[0].axes.length }, () => [])
  let index = 0
  for (let time = first; time < end; time += stepMs) {
    while (samples[index + 1].time < time) index++
    const before = samples[index]
    const after = samples[index + 1]
    if (after.time - before.time > 145) return []
    const fraction = (time - before.time) / (after.time - before.time)
    axes.forEach((values, axis) => {
      const start = before.axes[axis]
      const finish = after.axes[axis]
      values.push(start === null || finish === null ? null : start + fraction * (finish - start))
    })
  }

  const candidates: CadenceCandidate[] = []
  for (const [axis, values] of axes.entries()) {
    if (!values.every(value => value !== null)) continue
    const rotating = rotationAxis(axis)
    // Smooth fast sensor jitter before looking for the pedal rhythm.
    const smoothed = values.slice(2, -2).map((value, i) =>
      (values[i] + 2 * values[i + 1] + 3 * value + 2 * values[i + 3] + values[i + 4]) / 9)
    const changes = smoothed.slice(1).map((value, i) => value - smoothed[i])
    const changeFloor = rotating ? (recovery ? .0007 : .0018) : (recovery ? .000075 : .00025)
    if (rms(changes.slice(-27)) < Math.max(changeFloor, rms(changes) * .23)) continue

    // Remove the gravity baseline and slow tilt without discarding small periodic motion.
    const radius = recovery ? 24 : 18
    const count = radius * 2 + 1
    let sum = smoothed.slice(0, count).reduce((total, value) => total + value, 0)
    const signal: number[] = []
    for (let i = radius; i < smoothed.length - radius; i++) {
      signal.push(smoothed[i] - sum / count)
      sum += (smoothed[i + radius + 1] ?? 0) - smoothed[i - radius]
    }
    const floor = rotating ? (recovery ? .008 : .018) : (recovery ? .00055 : .0017)
    const energy = rms(signal)
    const weak = energy < (rotating ? .32 : .028)
    if (energy < floor || rms(signal.slice(-48)) < Math.max(floor, energy * .24)) continue
    if (weak && energy < rms(smoothed.map((value, i) => values[i + 2] - value)) * 1.35) continue

    const longestLag = Math.min(maxLag, Math.floor(signal.length / (recovery ? 1.9 : 2.25)))
    const scores = Array.from({ length: longestLag + 2 }, (_, lag) => {
      if (lag < minLag - 1) return 0
      const recent = Math.max(lag, signal.length - Math.max(42, lag))
      return Math.min(correlation(signal, lag), correlation(signal, lag, recent) + .07)
    })
    const threshold = Math.max(recovery ? .84 : weak ? .78 : .71, Math.max(...scores) * .88)
    const peaks: { lag: number; rpm: number; score: number }[] = []
    for (let lag = minLag; lag <= longestLag; lag++) {
      const [left, peak, right] = scores.slice(lag - 1, lag + 2)
      if (peak < threshold || peak < left || peak <= right) continue
      const fractionalLag = lag + .5 * (left - right) / (left - 2 * peak + right)
      const rpm = Math.round(60_000 / (stepMs * fractionalLag))
      peaks.push({ lag, rpm, score: peak })
    }
    const shortest = peaks[0]
    if (!shortest) continue
    // Two bumps per pedal turn can produce a fast peak and a stronger full-turn repeat.
    const fullTurn = peaks.find(peak => Math.abs(peak.lag - shortest.lag * 2) <= 3 &&
      peak.score > shortest.score + (prior !== null && Math.abs(peak.rpm - prior) <= 9 ? .018 : .035))
    const peak = fullTurn ?? shortest
    // The linear and gravity-inclusive readings can reflect the same accelerometer axis.
    candidates.push({ rpm: peak.rpm, score: peak.score, axis: axis >= 6 ? axis - 6 : axis })
  }
  return candidates
}

function cadenceCandidate(samples: Sample[], prior: number | null = null, recovery = false) {
  const last = samples.at(-1)
  if (!last) return
  const observations = (recovery ? recoveryWindowsMs : windowsMs).flatMap((window, index) => {
    const recent = samples.filter(sample => sample.time >= last.time - window)
    return estimateWindow(recent, prior, recovery).map(candidate => ({ ...candidate, window: index }))
  })
  let best: { rpm: number; score: number; recentRpm?: number } | undefined
  let recentBest: { rpm: number; score: number } | undefined
  for (const candidate of observations) {
    const matches = observations.filter(observation => Math.abs(observation.rpm - candidate.rpm) <= 7)
    const axes = new Set(matches.map(observation => observation.axis)).size
    const windows = new Set(matches.map(observation => observation.window)).size
    const continuity = prior === null ? (candidate.rpm >= 55 && candidate.rpm <= 115 ? .10 : 0)
      : Math.max(0, 1 - Math.abs(candidate.rpm - prior) / 22) * .38
    const score = candidate.score + Math.min(axes - 1, 3) * .13 + (windows - 1) * .064 + continuity
    if (!best || score > best.score) {
      const weighted = matches.reduce((sum, observation) => sum + observation.rpm * observation.score, 0)
      const weight = matches.reduce((sum, observation) => sum + observation.score, 0)
      best = { rpm: Math.round(weighted / weight), score }
    }
    // Long windows can still agree on the sprint after the newest samples have slowed.
    if (candidate.window < 2) {
      const recent = matches.filter(match => match.window < 2)
      const recentAxes = new Set(recent.map(match => match.axis)).size
      const recentWindows = new Set(recent.map(match => match.window)).size
      const recentScore = candidate.score + (recentAxes - 1) * .13 + (recentWindows - 1) * .12 - candidate.window * .08
      if ((recentAxes > 1 || recentWindows > 1) && (!recentBest || recentScore > recentBest.score)) {
        recentBest = { rpm: candidate.rpm, score: recentScore }
      }
    }
  }
  if (best) best.recentRpm = recentBest?.rpm
  return best
}

export function estimateCadence(samples: Sample[]): number {
  return cadenceCandidate(samples)?.rpm ?? 0
}

function isStill(samples: Sample[], quietMs: number) {
  const end = samples.at(-1)
  if (!end) return false
  if (end.time - samples[0].time < quietMs) return false
  const start = samples.findIndex(sample => sample.time >= end.time - quietMs)
  const recent = samples.slice(Math.max(0, start - 1))
  if (recent.length < 28 || recent.some((sample, i) => i > 0 && sample.time - recent[i - 1].time > 145)) return false

  const axes = end.axes.flatMap((_, index) => {
    const values = recent.map(sample => sample.axes[index])
    if (!values.every(value => value !== null)) return []
    const smoothed = values.slice(2, -2).map((value, i) =>
      (values[i] + 2 * values[i + 1] + 3 * value + 2 * values[i + 3] + values[i + 4]) / 9)
    return [{ values: values.sort((a, b) => a - b), smoothed: smoothed.sort((a, b) => a - b), rotating: rotationAxis(index) }]
  })
  return axes.length > 0 && axes.every(({ values, smoothed, rotating }) => {
    // Isolated interruptions and a constant sensor offset should not look like pedaling.
    const tail = Math.floor(values.length * .05)
    const smoothedTail = Math.floor(smoothed.length * .08)
    return values[values.length - 1 - tail] - values[tail] < (rotating ? .45 : .025) &&
      smoothed[smoothed.length - 1 - smoothedTail] - smoothed[smoothedTail] < (rotating ? .033 : .0028)
  })
}

export function updateCadence(samples: Sample[], previous: CadenceTracker, otherStreams: Sample[][] = []): CadenceTracker {
  const streams = [samples, ...otherStreams].filter(stream => stream.length > 0)
  const time = Math.max(...streams.map(stream => stream[stream.length - 1].time))
  if (!streams.length) return { rpm: null, signal: 'waiting', pendingJump: 0 }
  const { lastTrackedAt = -Infinity, targetRpm, slowingUntil } = previous
  const held = time - lastTrackedAt < cadenceHoldMs ? previous.rpm : null
  const last = held !== null && held > 0 ? held : null
  let candidate = cadenceCandidate(samples, last)
  // Try the direct sensor streams if the usual motion events cannot resolve a cadence.
  if (!candidate) {
    for (const stream of otherStreams) {
      const next = cadenceCandidate(stream, last)
      if (next && (!candidate || next.score > candidate.score)) candidate = next
    }
  }
  // High-energy sprint samples can mask a quieter rhythm in the normal windows.
  // Use shorter, more sensitive windows while recovering an existing reading.
  let recovering = false
  if (!candidate && lastTrackedAt > -Infinity) {
    for (const stream of streams) {
      const next = cadenceCandidate(stream, last, true)
      if (next && (!candidate || next.score > candidate.score)) candidate = next
    }
    recovering = candidate !== undefined
  }
  const quietMs = targetRpm === undefined ? stillnessMs : movingStillnessMs
  // The low-energy fallback can recover a slower rhythm. Require the normal
  // estimator to corroborate an acceleration before raising a tracked cadence.
  if (!candidate || (recovering && targetRpm !== undefined && candidate.rpm > targetRpm + 12)) {
    if (!candidate && time - lastTrackedAt >= movingStopMs &&
        streams.every(stream => time - stream[stream.length - 1].time < 500 && isStill(stream, quietMs))) {
      return { rpm: 0, signal: 'tracking', pendingJump: 0 }
    }
    return { rpm: held, signal: 'waiting', pendingJump: 0, lastTrackedAt, targetRpm, slowingUntil }
  }
  const { recentRpm } = candidate
  const recentSlowdown = recentRpm !== undefined && targetRpm !== undefined &&
    recentRpm < targetRpm - 5 && recentRpm < candidate.rpm - 5
  const rpm = recentSlowdown ? recentRpm : candidate.rpm
  const sameCandidate = Math.abs(rpm - previous.pendingJump) <= 8
  const pendingJump = sameCandidate ? previous.pendingJump : rpm
  const pendingCount = sameCandidate ? (previous.pendingCount ?? 0) + 1 : 1
  const delta = last === null ? 0 : rpm - last
  const targetChange = rpm - (targetRpm ?? rpm)
  const reacquiring = time - lastTrackedAt > 1050 || time < (slowingUntil ?? 0)
  const possibleDouble = targetRpm !== undefined && rpm >= 1.75 * targetRpm && rpm <= 2.25 * targetRpm
  const required = targetRpm === undefined ? 3
    : possibleDouble || (reacquiring && targetChange > 32) ? 8
    : targetChange > 36 ? 5
    : targetChange > 10 || targetChange < -17 ? 3 : 1
  if (pendingCount < required) {
    return { rpm: held, signal: 'waiting', pendingJump, pendingCount, lastTrackedAt, targetRpm, slowingUntil }
  }
  // The display can still be catching up to a sprint when the measured rhythm turns down.
  const pauseRiseUntil = targetRpm !== undefined && rpm < targetRpm - 5
    ? time + 2100
    : slowingUntil
  const change = delta > 0 && time < (pauseRiseUntil ?? 0) ? 0 : delta * .34
  return {
    rpm: last === null ? rpm : last + Math.max(-8, Math.min(8, change)),
    signal: 'tracking',
    pendingJump,
    pendingCount,
    lastTrackedAt: time,
    targetRpm: rpm,
    slowingUntil: pauseRiseUntil,
  }
}

function finite(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

const signalLabels: Record<MotionState, string> = {
  off: 'Motion off',
  connecting: 'Checking sensors',
  waiting: 'Finding pedal rhythm',
  tracking: 'Cadence detected',
  'no-data': 'No sensor data',
}

export function cadenceStatus(signal: MotionState, rpm: number | null) {
  if (signal === 'tracking' && rpm === 0) return 'Stopped'
  if (signal === 'waiting' && rpm !== null && rpm > 0) return 'Last reading · finding rhythm'
  return signalLabels[signal]
}

export function useMotionCadence(onSample?: (source: string, sample: Sample) => void) {
  const [enabled, setEnabled] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [reading, setReading] = useState<CadenceReading>({ rpm: null, signal: 'off' })

  async function enable() {
    setError('')
    if (!window.isSecureContext) {
      setError('Open the class link over HTTPS to enable motion sensors.')
      return
    }
    const motion = window.DeviceMotionEvent as MotionApi | undefined
    if (!motion && !hasDirectMotion(window)) {
      setError('This browser does not expose phone motion sensors.')
      return
    }
    setPending(true)
    try {
      // Browsers that expose this method require it directly from the tap.
      if (motion?.requestPermission && await motion.requestPermission() !== 'granted') {
        setError('Motion access was declined. Check this site’s motion permissions in your browser.')
        return
      }
      setReading({ rpm: null, signal: 'connecting' })
      setEnabled(true)
    } catch {
      setError('The browser could not grant motion access. Try opening the link in your main browser.')
    } finally {
      setPending(false)
    }
  }

  useEffect(() => {
    if (!enabled) return
    const streams = new Map<string, Sample[]>()
    let checkingSince = performance.now()
    let evaluatedAt = -Infinity
    let estimate: CadenceTracker = { rpm: null, signal: 'connecting', pendingJump: 0 }

    function record(source: string, axes: (number | null)[]) {
      if (document.hidden || axes.every(value => value === null)) return
      const time = performance.now()
      const buffer = streams.get(source)
      if (buffer && time <= buffer[buffer.length - 1].time) return
      const motionSample = { time, axes }
      if (buffer) buffer.push(motionSample)
      else streams.set(source, [motionSample])
      onSample?.(source, motionSample)
    }

    function sample(event: DeviceMotionEvent) {
      const acceleration = event.accelerationIncludingGravity
      const linearAcceleration = event.acceleration
      const rotation = event.rotationRate
      const axes = [
        finite(acceleration?.x), finite(acceleration?.y), finite(acceleration?.z),
        finite(rotation?.alpha), finite(rotation?.beta), finite(rotation?.gamma),
        finite(linearAcceleration?.x), finite(linearAcceleration?.y), finite(linearAcceleration?.z),
      ]
      record('device-motion', axes)
    }

    function resetWhenVisibilityChanges() {
      streams.clear()
      evaluatedAt = -Infinity
      estimate = { rpm: null, signal: 'connecting', pendingJump: 0 }
      checkingSince = performance.now()
      setReading(estimate)
    }

    window.addEventListener('devicemotion', sample)
    const stopDirect = startDirectMotion(window, record)
    document.addEventListener('visibilitychange', resetWhenVisibilityChanges)
    const timer = window.setInterval(() => {
      if (document.hidden) return
      const now = performance.now()
      for (const [source, buffer] of streams) {
        if (now - buffer[buffer.length - 1].time >= 1200) streams.delete(source)
        else streams.set(source, buffer.filter(sample => now - sample.time <= historyMs))
      }
      const latestSample = Math.max(...[...streams.values()].map(buffer => buffer[buffer.length - 1].time))
      const fresh = now - latestSample < 1200
      if (!fresh) {
        estimate = { rpm: null, signal: now - checkingSince > 3400 ? 'no-data' : 'connecting', pendingJump: 0 }
        setReading(estimate)
        return
      }
      if (latestSample === evaluatedAt) return
      evaluatedAt = latestSample

      const samples = streams.get('device-motion') ?? []
      const direct = [...streams.values()].filter(buffer => buffer !== samples)
      estimate = updateCadence(samples, estimate, direct)
      const next = { rpm: estimate.rpm === null ? null : Math.round(estimate.rpm), signal: estimate.signal }
      setReading(previous => previous.rpm === next.rpm && previous.signal === next.signal ? previous : next)
    }, updateMs)
    return () => {
      window.removeEventListener('devicemotion', sample)
      stopDirect()
      document.removeEventListener('visibilitychange', resetWhenVisibilityChanges)
      window.clearInterval(timer)
    }
  }, [enabled, onSample])

  function disable() {
    setEnabled(false)
    setReading({ rpm: null, signal: 'off' })
    setError('')
  }

  return { ...reading, enabled, pending, error, enable, disable }
}
