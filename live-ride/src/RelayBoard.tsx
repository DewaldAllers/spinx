import { useEffect, useRef } from 'react'
import { drawRelayLane, laneHeight, laneWidth, relayBackdrop, relayPace } from './relayAnimation'
import type { RelayRound } from './types'

const teamNames = { volt: 'Volt', flare: 'Flare' }
const teamColors = { volt: '#d5ff42', flare: '#b0adff' }

type RelayTeam = RelayRound['teams'][number]

function RelayLane({ team, round }: { team: RelayTeam; round: RelayRound }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const state = useRef({ team, round, handoffAt: -Infinity })
  useEffect(() => {
    const previous = state.current
    const newLeg = round.status === 'running' && round.startsAt === previous.round.startsAt && round.leg > previous.round.leg
    state.current = { team, round, handoffAt: newLeg ? performance.now() : previous.handoffAt }
  }, [team, round])
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    ctx.setTransform(2, 0, 0, 2, 0, 0)
    const backdrop = relayBackdrop()
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let previousTime = 0
    let phase = 0
    let travel = 0
    let rpm = 0
    function paint(time: number) {
      if (!ctx) return
      const { team, round, handoffAt } = state.current
      const dt = Math.min(50, time - previousTime) / 1000
      previousTime = time
      const target = round.status === 'running' && !reduced.matches ? team.rpm : 0
      rpm += (target - rpm) * (1 - Math.exp(-dt * 6))
      const pace = relayPace(rpm)
      phase = (phase + dt * Math.PI * 2 * pace.cyclesPerSecond) % (Math.PI * 2)
      travel += dt * pace.trackSpeed
      const handoff = reduced.matches ? 1 : Math.min(1, (time - handoffAt) / 1100)
      drawRelayLane(ctx, backdrop, teamColors[team.id], travel, phase, pace, handoff)
      frame = requestAnimationFrame(paint)
    }
    frame = requestAnimationFrame(paint)
    return () => cancelAnimationFrame(frame)
  }, [])
  return <canvas ref={canvas} className="relay-lane" width={laneWidth * 2} height={laneHeight * 2} aria-hidden="true" />
}

function secondsUntil(deadline: number, serverNow: number) {
  return Math.max(0, Math.ceil((deadline - serverNow) / 1000))
}

export function RelayRiderStatus({ round, playerId, serverNow }: { round: RelayRound; playerId: string; serverNow: number }) {
  const team = round.teams.find(team => team.runners.some(runner => runner.id === playerId))
  if (round.status === 'finished') return null
  if (!team) return <p className="relay-rider-note">You’re off the baton this round.</p>
  const leg = team.runners.findIndex(runner => runner.id === playerId)
  const current = round.leg === leg
  const next = round.leg + 1 === leg
  const seconds = secondsUntil(round.status === 'countdown' ? round.startsAt : round.legEndsAt, serverNow)
  return <div className={'relay-rider-note ' + team.id} data-ready={(current || next) || undefined}>
    <strong>Team {teamNames[team.id]}</strong>
    <span>{current ? (round.status === 'countdown' ? 'You start in ' : 'Your sprint · ') + seconds + ' s'
      : next && round.status === 'running' ? 'You’re up next · ' + seconds + ' s'
      : leg < round.leg ? 'Your sprint is complete' : 'You sprint on leg ' + (leg + 1)}</span>
  </div>
}

export function RelayBoard({ round, serverNow, scene = false, projector = false }: {
  round: RelayRound; serverNow: number; scene?: boolean; projector?: boolean
}) {
  const finished = round.status === 'finished'
  const countdown = round.status === 'countdown'
  const seconds = secondsUntil(countdown ? round.startsAt : round.legEndsAt, serverNow)
  const lastLeg = round.leg + 1 === round.teams[0].runners.length
  const [leader, trailer] = [...round.teams].sort((a, b) => b.metres - a.metres)
  const gap = leader.metres - trailer.metres
  const title = finished ? round.winner && round.winner !== 'tie' ? teamNames[round.winner] + ' wins' : 'Relay tied'
    : countdown ? 'Get ready' : 'Leg ' + (round.leg + 1) + ' of ' + round.teams[0].runners.length
  return <section className={'race-board relay-board' + (projector ? ' projector-stage' : '')}>
    <div className="race-heading relay-heading">
      <div><p className="eyebrow">BATON RELAY</p><h2>{title}</h2>
        <p className="race-lead">{gap ? teamNames[leader.id] + ' leads by ' + gap + ' m' : 'Teams are level'}</p>
      </div>
      {!finished && <div className="display-clock"><b>{seconds}s</b><span>{countdown ? 'TO START' : lastLeg ? 'TO FINISH' : 'TO HANDOFF'}</span></div>}
    </div>
    <div className="relay-lanes">
      {round.teams.map(team => {
        const current = team.runners[round.leg]
        const next = team.runners[round.leg + 1]
        return <article key={team.id} className={'relay-team ' + team.id}>
          <div className="relay-team-heading"><h3>{teamNames[team.id]}</h3><strong>{team.metres} <small>m</small></strong></div>
          {scene && <RelayLane team={team} round={round} />}
          {!finished && <dl className="relay-roster">
            <div><dt>{countdown ? 'Starting rider' : 'Sprinting'}</dt><dd>{current.name}</dd></div>
            <div data-ready={!countdown && seconds <= 5 && !!next || undefined}>
              <dt>{next ? 'Up next' : 'Final leg'}</dt><dd>{next?.name ?? 'Finish'}</dd>
            </div>
          </dl>}
        </article>
      })}
    </div>
    {round.alternate && !projector && !finished && <p className="score-note">{round.alternate.name} sits out this round so both teams have equal sprint time.</p>}
  </section>
}
