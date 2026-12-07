const metresPerTurn = 4

export const relayDurations = [15, 30, 60]

export function relayIsActive(relay) {
  return !!relay && relay.status !== 'finished'
}

export function relayHasRider(relay, id) {
  return relay.teams.some(team => team.runners.some(runner => runner.id === id))
}

export function createRelay(roster, duration, now, previousAlternate, instructorId) {
  const lineUp = [...roster]
  // Equal numbers of sprints give both teams the same scoring time.
  const alternate = lineUp.length % 2
    ? lineUp.splice(lineUp.findIndex(rider => rider.id !== previousAlternate && rider.id !== instructorId), 1)[0]
    : null
  const teams = ['volt', 'flare'].map((id, index) => ({
    id, metres: 0,
    runners: lineUp.filter((_, slot) => slot % 2 === index).map(({id, name}) => ({ id, name })),
  }))
  const startsAt = now + 3000
  const legMs = duration * 1000
  return {
    teams, alternate: alternate && {id: alternate.id, name: alternate.name},
    status: 'countdown', startsAt, endsAt: startsAt + teams[0].runners.length * legMs,
    finishedAt: null, winner: null, legMs, scoredAt: startsAt,
  }
}

function participant(room, id) {
  return id === room.instructor?.id ? room.instructor : room.riders.get(id)
}

function legIndex(relay, time) {
  return Math.max(0, Math.min(relay.teams[0].runners.length - 1, Math.floor((time - relay.startsAt) / relay.legMs)))
}

export function advanceRelay(room, now, sampleLifetime, endEarly = false) {
  const relay = room.relay
  if (!relayIsActive(relay) || now < relay.startsAt) return
  const until = Math.min(now, relay.endsAt)
  let from = relay.scoredAt
  while (from < until) {
    const leg = legIndex(relay, from)
    const to = Math.min(until, relay.startsAt + (leg + 1) * relay.legMs)
    for (const team of relay.teams) {
      const rider = participant(room, team.runners[leg].id)
      if (!rider) continue
      const sampleStart = Math.max(from, rider.lastSample)
      const sampleEnd = Math.min(to, rider.lastSample + sampleLifetime)
      team.metres += rider.rpm * Math.max(0, sampleEnd - sampleStart) / 60_000 * metresPerTurn
    }
    from = to
  }
  relay.scoredAt = from
  if (!endEarly && now < relay.endsAt) {
    relay.status = 'running'
    return
  }
  relay.status = 'finished'
  relay.finishedAt = until
  const [volt, flare] = relay.teams.map(team => Math.round(team.metres))
  relay.winner = volt === flare ? 'tie' : volt > flare ? 'volt' : 'flare'
}

export function publicRelay(room, now, sampleLifetime) {
  const relay = room.relay
  if (!relay) return null
  const { status, startsAt, endsAt, finishedAt, winner, alternate, legMs } = relay
  const leg = legIndex(relay, finishedAt ?? now)
  const legEndsAt = startsAt + (leg + 1) * legMs
  return {
    status, startsAt, endsAt, finishedAt, winner, alternate, leg, legEndsAt,
    teams: relay.teams.map(team => {
      const rider = participant(room, team.runners[leg].id)
      const rpm = status === 'running' && rider && now - rider.lastSample < sampleLifetime ? rider.rpm : 0
      return { id: team.id, runners: team.runners, metres: Math.round(team.metres), rpm }
    }),
  }
}
