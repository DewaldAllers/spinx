type MotionSensor = EventTarget & {
  x: number | null
  y: number | null
  z: number | null
  start(): void
  stop(): void
}

type MotionSensorConstructor = new (options: { frequency: number }) => MotionSensor
type MotionNames = 'Accelerometer' | 'Gyroscope' | 'LinearAccelerationSensor'

const sensorTypes = [
  ['Accelerometer', 0, 1],
  ['Gyroscope', 3, 180 / Math.PI],
  ['LinearAccelerationSensor', 6, 1],
] as const

function constructors(device: Window) {
  return device as Window & Partial<Record<MotionNames, MotionSensorConstructor>>
}

export function hasDirectMotion(device: Window) {
  return sensorTypes.some(([name]) => typeof constructors(device)[name] === 'function')
}

export function startDirectMotion(device: Window, receive: (source: MotionNames, axes: (number | null)[]) => void) {
  const stop: (() => void)[] = []
  for (const [name, offset, units] of sensorTypes) {
    const Sensor = constructors(device)[name]
    if (!Sensor) continue
    try {
      const sensor = new Sensor({ frequency: 50 })
      const read = () => {
        const axes: (number | null)[] = Array(9).fill(null)
        for (const [index, value] of [sensor.x, sensor.y, sensor.z].entries()) {
          if (value !== null && Number.isFinite(value)) axes[offset + index] = value * units
        }
        if (axes.some(value => value !== null)) receive(name, axes)
      }
      const cleanup = () => {
        sensor.removeEventListener('reading', read)
        sensor.removeEventListener('error', cleanup)
        sensor.stop()
      }
      stop.push(cleanup)
      sensor.addEventListener('reading', read)
      sensor.addEventListener('error', cleanup)
      sensor.start()
    } catch {
      // The legacy device motion stream stays available if a direct sensor cannot start.
    }
  }
  return () => stop.forEach(cleanup => cleanup())
}
