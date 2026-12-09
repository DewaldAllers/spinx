import type { ClassSession, CommandValue, Mode, MotionState, RiderSession, Room } from './types'

class RequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

async function request<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, body ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  } : { signal, cache: 'no-store' })
  const data = await response.json().catch(() => null)
  if (!response.ok || data === null) {
    throw new RequestError(data?.error || 'SpinX could not connect. Try again.', response.status)
  }
  return data
}

export const api = {
  createRoom: (hostName: string, title: string, mode: Mode) =>
    request<{ room: Room; hostId: string }>('/api/rooms', { hostName, title, mode }),
  getRoom: (code: string, signal?: AbortSignal) => request<{ room: Room }>('/api/rooms/' + code, undefined, signal),
  joinRoom: (code: string, name: string) =>
    request<RiderSession>('/api/rooms/' + code + '/join', { name }),
  command: (code: string, hostId: string, command: string, value?: CommandValue) =>
    request('/api/rooms/' + code + '/command', { hostId, command, value }),
  telemetry: (code: string, session: ClassSession, rpm: number, signal: MotionState) =>
    request('/api/rooms/' + code + '/telemetry', { ...session, rpm, signal }),
  postActivity: (code: string, session: ClassSession, kind: 'comment' | 'reaction', value: string) =>
    request('/api/rooms/' + code + '/activity', { ...session, kind, value }),
}

export function subscribeToRoom(code: string, onRoom: (room: Room) => void, onConnection: (open: boolean) => void, onMissing: () => void) {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  let socket: WebSocket | undefined
  let requestController: AbortController | undefined
  let lastSocketUpdate: number | null = null
  let lastRoomUpdate = -Infinity
  let lastSocketAttempt = -Infinity
  let lastKeepAlive = Date.now()
  let stopped = false

  function disconnect() {
    if (!socket) return
    socket.onmessage = null
    socket.onclose = null
    socket.close()
    socket = undefined
    lastSocketUpdate = null
  }

  function receive(room: Room) {
    lastRoomUpdate = Date.now()
    onRoom(room)
    onConnection(true)
    if (room.endedAt) stop()
  }

  function connect() {
    lastSocketAttempt = Date.now()
    const connection = new WebSocket(protocol + '//' + location.host + '/ws?code=' + encodeURIComponent(code))
    socket = connection
    connection.onmessage = event => {
      const message = JSON.parse(event.data) as { type: string; room: Room }
      if (message.type !== 'room') return
      lastSocketUpdate = Date.now()
      receive(message.room)
    }
    connection.onclose = () => {
      socket = undefined
      lastSocketUpdate = null
      void poll()
    }
  }

  async function poll() {
    if (stopped || requestController) return
    const controller = new AbortController()
    requestController = controller
    const timeout = window.setTimeout(() => controller.abort(), 6000)
    const startedAt = Date.now()
    try {
      const { room } = await api.getRoom(code, controller.signal)
      if (!stopped && (lastSocketUpdate === null || lastSocketUpdate < startedAt)) receive(room)
    } catch (error) {
      if (!stopped && (lastSocketUpdate === null || lastSocketUpdate < startedAt) &&
          error instanceof RequestError && error.status === 404) {
        stop()
        onMissing()
      }
    } finally {
      window.clearTimeout(timeout)
      requestController = undefined
    }
  }

  function maintain() {
    const now = Date.now()
    if (now - lastRoomUpdate > 6500) onConnection(false)
    if (socket && now - (lastSocketUpdate ?? lastSocketAttempt) > 6500) disconnect()
    if (!socket && now - lastSocketAttempt >= 5000) connect()
    if (lastSocketUpdate === null || now - lastSocketUpdate >= 2000) void poll()
    else if (socket?.readyState === WebSocket.OPEN && now - lastKeepAlive >= 45_000) {
      socket.send('keepalive')
      lastKeepAlive = now
    }
  }

  function stop() {
    stopped = true
    window.clearInterval(timer)
    window.removeEventListener('online', maintain)
    requestController?.abort()
    disconnect()
  }

  const timer = window.setInterval(maintain, 1500)
  window.addEventListener('online', maintain)
  connect()
  void poll()
  return stop
}
