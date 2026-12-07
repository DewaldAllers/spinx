type Point = [number, number]

export const laneWidth = 460
export const laneHeight = 196
const trackY = 155
const cycle = Math.PI * 2

function stroke(ctx: CanvasRenderingContext2D, points: Point[], color: string, width: number) {
  ctx.beginPath()
  ctx.moveTo(...points[0])
  for (const point of points.slice(1)) ctx.lineTo(...point)
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.stroke()
}

function shape(ctx: CanvasRenderingContext2D, points: Point[], fill: string | CanvasGradient) {
  ctx.beginPath()
  ctx.moveTo(...points[0])
  for (const point of points.slice(1)) ctx.lineTo(...point)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
}

function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string) {
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry, 0, 0, cycle)
  ctx.fillStyle = fill
  ctx.fill()
}

function mix(a: number, b: number, fraction: number) {
  return a + (b - a) * fraction
}

function ease(value: number) {
  return value * value * (3 - 2 * value)
}

function jointFromFoot(hip: Point, foot: Point): Point {
  const dx = foot[0] - hip[0]
  const dy = foot[1] - hip[1]
  const distance = Math.max(1, Math.hypot(dx, dy))
  const half = Math.min(distance / 2, 28.9)
  const bend = Math.sqrt(29 ** 2 - half ** 2)
  return [hip[0] + (dx * half + dy * bend) / distance, hip[1] + (dy * half - dx * bend) / distance]
}

function legStep(phase: number, amount: number, far: boolean): { heel: Point; toe: Point } {
  const step = ((phase / cycle + (far ? .5 : 0)) % 1 + 1) % 1
  const stance = .45
  const swing = Math.max(0, (step - stance) / (1 - stance))
  const lift = Math.sin(swing * Math.PI)
  const x = step < stance ? mix(27, -27, step / stance) : mix(-27, 27, ease(swing))
  const heel: Point = [mix(far ? -11 : 10, x, amount), -5 - lift * 24 * amount]
  return { heel, toe: [heel[0] + 11, heel[1] + 2 + lift * 6 * amount] }
}

function armPose(shoulder: Point, phase: number, amount: number, far: boolean, reach: number): { elbow: Point; hand: Point } {
  const swing = -Math.cos(phase + (far ? Math.PI : 0)) * amount
  const elbow: Point = [shoulder[0] - 7 + swing * 21, shoulder[1] + 23 - Math.abs(swing) * 6]
  const hand: Point = [elbow[0] + 16 + swing * 3, elbow[1] - 11 - swing * 5]
  if (reach > 0) {
    return { elbow: [mix(elbow[0], shoulder[0] + 22, reach), mix(elbow[1], shoulder[1] + 6, reach)],
      hand: [mix(hand[0], shoulder[0] + 43, reach), mix(hand[1], shoulder[1] + 5, reach)] }
  }
  if (reach < 0) {
    return { elbow: [mix(elbow[0], shoulder[0] - 20, -reach), mix(elbow[1], shoulder[1] + 7, -reach)],
      hand: [mix(hand[0], shoulder[0] - 39, -reach), mix(hand[1], shoulder[1] + 8, -reach)] }
  }
  return { elbow, hand }
}

function drawRunner(ctx: CanvasRenderingContext2D, x: number, phase: number, amount: number, kit: string, alpha: number, reach = 0): Point {
  ctx.save()
  ctx.globalAlpha *= alpha
  ctx.translate(x, trackY)
  ellipse(ctx, 0, 1, 36, 5, '#03081799')
  const bounce = (Math.cos(phase * 2) - 1) * 2.9 * amount
  const hip: Point = [0, -52 + bounce]
  const shoulder: Point = [4 + amount * 10, -86 + bounce]
  const nearArm = armPose(shoulder, phase, amount, false, reach)

  function drawLeg(far: boolean) {
    const { heel, toe } = legStep(phase, amount, far)
    const knee = jointFromFoot(hip, heel)
    const thigh: Point = [mix(hip[0], knee[0], .57), mix(hip[1], knee[1], .57)]
    const skin = far ? '#9b675e' : '#dc9c78'
    stroke(ctx, [hip, knee, heel], '#101b2b', 10)
    stroke(ctx, [thigh, knee, heel], skin, 7)
    stroke(ctx, [hip, thigh], far ? '#26354d' : '#334761', 10)
    stroke(ctx, [heel, toe], far ? '#8099ae' : '#eaf8ff', 7)
    stroke(ctx, [[heel[0] - 2, heel[1] + 3], [toe[0] + 1, toe[1] + 3]], '#3a5a75', 2)
    if (!far) stroke(ctx, [[toe[0] - 5, toe[1] - 1], toe], kit, 2)
  }

  const farArm = armPose(shoulder, phase, amount, true, 0)
  stroke(ctx, [shoulder, farArm.elbow, farArm.hand], '#9b675e', 7)
  drawLeg(true)
  drawLeg(false)

  const torso = ctx.createLinearGradient(shoulder[0] - 10, shoulder[1], hip[0] + 9, hip[1])
  torso.addColorStop(0, '#f5faff')
  torso.addColorStop(.22, kit)
  torso.addColorStop(1, '#334761')
  shape(ctx, [[shoulder[0] - 10, shoulder[1] - 2], [shoulder[0] + 6, shoulder[1] - 3],
    [shoulder[0] + 11, shoulder[1] + 9], [hip[0] + 9, hip[1] + 3],
    [hip[0] - 8, hip[1] + 2], [shoulder[0] - 11, shoulder[1] + 9]], torso)
  stroke(ctx, [[shoulder[0] - 7, shoulder[1] + 6], [hip[0] - 4, hip[1] - 2]], '#f8ffff88', 2)
  stroke(ctx, [shoulder, nearArm.elbow, nearArm.hand], '#162034', 9)
  stroke(ctx, [shoulder, nearArm.elbow, nearArm.hand], '#e1a580', 6)
  ellipse(ctx, nearArm.hand[0], nearArm.hand[1], 4, 3.5, '#efb18a')

  const headX = shoulder[0] + 7
  const headY = shoulder[1] - 16
  stroke(ctx, [[headX - 3, headY + 6], [headX - 5, shoulder[1] + 2]], '#c8876d', 7)
  ellipse(ctx, headX, headY, 9.2, 11.5, '#e1a580')
  shape(ctx, [[headX - 9, headY + 2], [headX - 10, headY - 7], [headX - 5, headY - 12],
    [headX + 5, headY - 13], [headX + 9, headY - 8], [headX + 2, headY - 5], [headX - 3, headY + 3]], '#243044')
  shape(ctx, [[headX + 7, headY - 3], [headX + 11, headY + 2], [headX + 7, headY + 4]], '#e1a580')
  stroke(ctx, [[headX - 9, headY - 4], [headX + 7, headY - 5]], kit, 2)
  ellipse(ctx, headX + 6, headY - 1, 1.1, 1.1, '#243044')
  ctx.restore()
  return [x + nearArm.hand[0], trackY + nearArm.hand[1]]
}

export function relayBackdrop() {
  const canvas = document.createElement('canvas')
  canvas.width = laneWidth
  canvas.height = laneHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const sky = ctx.createLinearGradient(0, 0, 0, 124)
  sky.addColorStop(0, '#081325')
  sky.addColorStop(1, '#284762')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, laneWidth, laneHeight)
  for (let tower = 20; tower < laneWidth; tower += 142) {
    const halo = ctx.createRadialGradient(tower, 17, 2, tower, 17, 54)
    halo.addColorStop(0, '#badfff66')
    halo.addColorStop(1, '#91c7ff00')
    ctx.fillStyle = halo
    ctx.fillRect(tower - 54, 0, 108, 73)
    ctx.fillStyle = '#335675'
    ctx.fillRect(tower - 1, 17, 2, 40)
    ctx.fillStyle = '#d9efff'
    ctx.fillRect(tower - 11, 15, 22, 4)
  }
  for (let row = 0; row < 5; row++) {
    const y = 28 + row * 10
    ctx.fillStyle = row % 2 ? '#172b40' : '#1c344c'
    ctx.fillRect(0, y, laneWidth, 8)
    for (let seat = 0; seat < 66; seat++) {
      const tone = (seat * 7 + row * 19) % 17
      ctx.fillStyle = tone < 3 ? '#778ca4' : tone < 8 ? '#3d5874' : '#253f59'
      ctx.fillRect(seat * 7 + (row % 2) * 4, y + 3, 4, 2)
    }
  }
  ctx.fillStyle = '#14293d'
  ctx.fillRect(0, 81, laneWidth, 19)
  const track = ctx.createLinearGradient(0, 100, 0, laneHeight)
  track.addColorStop(0, '#21445b')
  track.addColorStop(.5, '#32546c')
  track.addColorStop(1, '#1b314a')
  ctx.fillStyle = track
  ctx.fillRect(0, 100, laneWidth, laneHeight - 100)
  return canvas
}

export function drawRelayLane(ctx: CanvasRenderingContext2D, backdrop: HTMLCanvasElement, color: string, travel: number, phase: number, rpm: number, handoff: number) {
  ctx.drawImage(backdrop, 0, 0)
  const drift = travel % 78
  for (let x = -78 - drift; x < laneWidth; x += 78) {
    stroke(ctx, [[x, 93], [x + 43, 93]], '#6faecc65', 2)
    stroke(ctx, [[x, 138], [x + 35, 138]], '#c6e6f859', 2)
    stroke(ctx, [[x - 12, 173], [x + 29, 173]], '#c6e6f859', 2)
  }
  stroke(ctx, [[0, 102], [laneWidth, 102]], '#b1c4d4a0', 1)
  stroke(ctx, [[0, 181], [laneWidth, 181]], color, 2)

  const amount = Math.min(1, rpm / 95)
  let hand: Point
  if (handoff < 1) {
    const reach = Math.sin(handoff * Math.PI) ** 2
    const outgoing = drawRunner(ctx, 220 - handoff * 95, phase, amount, color, 1 - ease(handoff), reach)
    const incoming = drawRunner(ctx, 220 + 98 * (1 - handoff) ** 2, phase + .5 * (1 - handoff), amount, color, mix(.68, 1, ease(handoff)), -reach)
    const pass = ease(Math.max(0, Math.min(1, (handoff - .4) / .23)))
    hand = [mix(outgoing[0], incoming[0], pass), mix(outgoing[1], incoming[1], pass)]
  } else {
    hand = drawRunner(ctx, 220, phase, amount, color, 1)
  }
  stroke(ctx, [[hand[0] - 4, hand[1] + 6], [hand[0] + 9, hand[1] - 6]], '#fef3a5', 4)
  stroke(ctx, [[hand[0] + 5, hand[1] - 2], [hand[0] + 9, hand[1] - 6]], '#ffffe8', 2)
}
