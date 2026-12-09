import { useCallback, useEffect, useRef, useState } from 'react'
import { useMotionCadence } from './cadence'
import type { MotionState } from './types'

const duration = 35_000
const phases = [
  { at: 0, label: 'Pedal steadily' },
  { at: 6000, label: 'Speed up' },
  { at: 13_000, label: 'Ease back to a steady pace' },
  { at: 24_000, label: 'Stop pedaling' },
]

type Capture = {
  samples: { source: string; ms: number; axes: (number | null)[] }[]
  estimates: { ms: number; rpm: number | null; signal: MotionState }[]
}

export function MotionTest() {
  const recording = useRef<(Capture & { startedAt: number }) | null>(null)
  const [finished, setFinished] = useState<Capture | null>(null)
  const [elapsed, setElapsed] = useState<number | null>(null)
  const onSample = useCallback((source: string, sample: { time: number; axes: (number | null)[] }) => {
    const current = recording.current
    if (!current) return
    const ms = Math.round(sample.time - current.startedAt)
    if (ms >= 0 && ms < duration) current.samples.push({ source, ms, axes: sample.axes })
  }, [])
  const motion = useMotionCadence(onSample)

  const finish = useCallback(() => {
    const current = recording.current
    if (!current) return
    recording.current = null
    setFinished({ samples: current.samples, estimates: current.estimates })
    setElapsed(null)
  }, [])
  const active = elapsed !== null
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => {
      const current = recording.current
      if (!current) return
      const ms = performance.now() - current.startedAt
      if (ms >= duration) finish()
      else setElapsed(ms)
    }, 200)
    return () => window.clearInterval(timer)
  }, [active, finish])

  useEffect(() => {
    const current = recording.current
    if (!current) return
    const ms = Math.round(performance.now() - current.startedAt)
    if (ms < duration) current.estimates.push({ ms, rpm: motion.rpm, signal: motion.signal })
  }, [motion.rpm, motion.signal])

  function start() {
    recording.current = {
      startedAt: performance.now(), samples: [], estimates: [{ ms: 0, rpm: motion.rpm, signal: motion.signal }],
    }
    setFinished(null)
    setElapsed(0)
  }

  function download() {
    if (!finished) return
    const data = {
      version: 1,
      axes: ['accelX', 'accelY', 'accelZ', 'gyroX', 'gyroY', 'gyroZ', 'linearX', 'linearY', 'linearZ'],
      phases,
      ...finished,
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'spinx-motion-test.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 5000)
  }

  const phase = elapsed === null ? null : phases.filter(candidate => candidate.at <= elapsed).at(-1)
  return <main className="form-shell">
    <section className="form-card">
      <h1>Phone motion test</h1>
      <p className="muted">Mount the phone as you do in class and keep this page open. The test takes 35 seconds. The motion file stays on this phone until you share it.</p>
      <p><strong>{motion.rpm ?? '—'} RPM</strong></p>
      {motion.error && <p className="error" role="alert">{motion.error}</p>}
      {motion.signal === 'no-data' && <p className="muted">The browser is sending no sensor readings.</p>}
      {!motion.enabled && <button className="primary wide" disabled={motion.pending} onClick={motion.enable}>Enable phone motion</button>}
      {motion.enabled && !active && <button className="primary wide" onClick={start}>Record motion test</button>}
      {phase && <p role="status"><b>{phase.label}</b> · {Math.ceil((duration - (elapsed ?? 0)) / 1000)} seconds left</p>}
      {active && <button className="secondary wide" onClick={finish}>Stop recording</button>}
      {finished && <button className="secondary wide" onClick={download}>Download motion file</button>}
    </section>
  </main>
}
