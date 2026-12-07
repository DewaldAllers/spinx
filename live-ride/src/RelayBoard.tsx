import { useEffect, useRef } from 'react'
import type { RelayRound } from './types'

const teamNames = { volt: 'Volt', flare: 'Flare' }
const teamColors = { volt: '#d5ff42', flare: '#b0adff' }
const sceneWidth = 460
const sceneHeight = 196

type RelayTeam = RelayRound['teams'][number]

function stroke(ctx: CanvasRenderingContext2D, points: number[][], color: string, width: number) {
  ctx.beginPath()
  points.forEach(([x, y], index) => {
    if (index) ctx.lineTo(x, y)
    else ctx.moveTo(x, y)
  })
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.stroke()
}

function runner(ctx: CanvasRenderingContext2D, x: number, phase: number, kit: string, alpha = 1, reaching = false) {
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.translate(x, 148 + 4 * Math.sin(phase * 2))
  const hip = [0, -46]
  const shoulder = [13, -79]
  for (const offset of [Math.PI, 0]) {
    const swing = Math.sin(phase + offset)
    const lift = Math.max(0, Math.cos(phase + offset))
    const knee = [swing * 26 + 7, -24 - lift * 12]
    const foot = [swing * 39 - 8, -lift * 28]
    const far = offset === Math.PI
    stroke(ctx, [hip, knee, foot], far ? '#627188' : '#bed7ef', 8)
    stroke(ctx, [foot, [foot[0] + 12, foot[1]]], far ? '#a0b2c8' : '#e8fbff', 5)
    const elbow = reaching && !far ? [31, -71] : [7 - swing * 23, -62]
    stroke(ctx, [shoulder, elbow, [elbow[0] + 18, elbow[1] - 9]], far ? '#627188' : '#bed7ef', 6)
  }
  stroke(ctx, [hip, shoulder], kit, 16)
  ctx.fillStyle = '#d0e4f7'
  ctx.beginPath()
  ctx.arc(19, -96, 10, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawLane(ctx: CanvasRenderingContext2D, color: string, travel: number, phase: number, handoff: number) {
  const sky = ctx.createLinearGradient(0, 0, 0, sceneHeight)
  sky.addColorStop(0, '#091326')
  sky.addColorStop(.66, '#182e47')
  sky.addColorStop(1, '#101d32')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, sceneWidth, sceneHeight)
  ctx.fillStyle = '#19354a'
  ctx.fillRect(0, 116, sceneWidth, 58)
  const drift = travel % 65
  for (let x = -65 - drift; x < sceneWidth; x += 65) {
    ctx.fillStyle = '#fff2'
    ctx.fillRect(x, 131, 30, 2)
    ctx.fillRect(x, 166, 30, 2)
    ctx.fillStyle = color
    ctx.globalAlpha = .25
    ctx.fillRect(x, 35, 29, 2)
    ctx.globalAlpha = 1
  }
  stroke(ctx, [[0, 116], [sceneWidth, 116]], '#4d6f88', 1)
  stroke(ctx, [[0, 174], [sceneWidth, 174]], color, 2)
  ctx.fillStyle = '#060e20a0'
  ctx.beginPath()
  ctx.ellipse(214, 150, 45, 6, 0, 0, Math.PI * 2)
  ctx.fill()

  if (handoff < 1) {
    runner(ctx, 213 - handoff * 90, phase, color, 1 - handoff, true)
    runner(ctx, 213 + (1 - handoff) * 70, phase + .7, color, .35 + handoff * .65)
    const batonX = 262 - handoff * 14
    stroke(ctx, [[batonX, 74], [batonX + 14, 64]], '#fff9bb', 5)
  } else {
    runner(ctx, 213, phase, color)
  }
}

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
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let previousTime = 0
    let phase = 0
    let travel = 0
    function paint(time: number) {
      if (!ctx) return
      const { team, round, handoffAt } = state.current
      const dt = Math.min(50, time - previousTime) / 1000
      previousTime = time
      if (!reduced.matches && round.status === 'running') {
        phase += dt * Math.PI * team.rpm / 30
        travel += dt * team.rpm * 1.25
      }
      const handoff = reduced.matches ? 1 : Math.min(1, (time - handoffAt) / 1100)
      drawLane(ctx, teamColors[team.id], travel, phase, handoff)
      frame = requestAnimationFrame(paint)
    }
    frame = requestAnimationFrame(paint)
    return () => cancelAnimationFrame(frame)
  }, [])
  return <canvas ref={canvas} className="relay-lane" width={sceneWidth * 2} height={sceneHeight * 2} aria-hidden="true" />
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
