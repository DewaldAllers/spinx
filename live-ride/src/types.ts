export type Mode = 'demo' | 'motion'
export type TeamId = 'volt' | 'flare'
export type MotionState = 'off' | 'connecting' | 'waiting' | 'tracking' | 'no-data'
export type RiderSession = { riderId: string; riderToken: string }
export type ClassSession = RiderSession | { hostId: string }

export type Rider = {
  id: string
  name: string
  color: string
  demo: boolean
  connected: boolean
  rpm: number
  lastCadence?: number
  signal: MotionState | 'demo'
  team: TeamId | null
  revolutions: number
}

export type TimedActivity = {
  status: 'countdown' | 'running' | 'finished'
  startsAt: number
  endsAt: number
  finishedAt?: number | null
}

export type Race = TimedActivity & {
  teams: { id: TeamId; size: number; score: number }[]
  winner: TeamId | 'tie' | null
  instructorTeam?: TeamId | null
}

export type DefenseDifficulty = 'easy' | 'medium' | 'hard'
export type CommandValue = string | number | { duration: number; difficulty?: DefenseDifficulty; includeInstructor?: boolean }

export type RelayRunner = { id: string; name: string }
export type RelayRound = TimedActivity & {
  teams: { id: TeamId; runners: RelayRunner[]; metres: number; rpm: number }[]
  alternate: RelayRunner | null
  leg: number
  legEndsAt: number
  winner: TeamId | 'tie' | null
}

export type DefenseRound = TimedActivity & {
  difficulty?: DefenseDifficulty
  wave: number
  shields: number
  maxShields: number
  destroyed: number
  cadence: number
  fireRate: number
  drones: { id: number; x: number; entersAt: number; reachesAt: number; outcome: 'hit' | 'breach' | null; outcomeAt: number | null }[]
  beams: { id: number; x: number; y: number; launchesAt: number; arrivesAt: number }[]
}

export type ClassComment = {
  id: string
  riderId: string
  name: string
  content: string
  at: number
}

export type Room = {
  code: string
  title: string
  hostName: string
  mode: Mode
  riders: Rider[]
  riderLimit?: number
  instructorCadence?: { rpm: number | null; live?: boolean } | null
  instructorInGame?: boolean
  race: Race | null
  relay?: RelayRound | null
  defense?: DefenseRound | null
  defenseDifficulties?: DefenseDifficulty[]
  reaction: { emoji: string; at: number; name?: string } | null
  comments?: ClassComment[]
  endedAt: number | null
  serverNow: number
}
