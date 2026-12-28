import { clamp, screen, type Point, type View } from './model'
import { ink, paper } from './terrain'

// Small animated details tied to sheet coordinates. The reader can find these
// by exploring or by advancing to a chapter with a close-up.
const details: [Point, string][] = [
  [[1012.7, 274], 'stones'],
  [[1030.5, 303.8], 'birds'],
  [[1092, 252], 'bees'],
  [[1158, 236.4], 'web'],
  [[1214.6, 211.4], 'barrel'],
  [[689.6, 321.3], 'willow'],
  [[941.9, 431.6], 'pool'],
  [[1207.32, 677.61], 'lights'],
  [[1302, 160], 'smoke'],
]
// Two cairns on either side of the pass, throwing a boulder in an arc.
function stoneThrow(c: CanvasRenderingContext2D, phase: number, scale: number) {
  c.scale(scale / 40, scale / 40)
  const t = phase % 2
  for (const side of [-1, 1]) {
    c.save()
    c.translate(96 * side, -75 - side * 9)
    c.scale(-side, 1)
    const reach = side === 1 ? t : 2 - t
    const lift = 16 * Math.cos(reach * Math.PI)
    const stones = [
      [0, -24, 9],
      [0, -6, 14],
      [-10, 12, 8],
      [10, 12, 8],
      [-14, 24, 8],
      [14, 24, 8],
      [14, -10 - lift * 0.5, 7],
      [23, -10 - lift, 8],
      [-17, -14, 8],
      [-21, -4, 6],
    ]
    for (const [x, y, r] of stones) {
      c.beginPath()
      for (let k = 0; k < 7; k++) {
        const a = (2 * Math.PI * k) / 7 + x * 0.2
        c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r)
      }
      c.closePath()
      c.fillStyle = ink
      c.fill()
      c.stroke()
      c.beginPath()
      c.moveTo(x - r * 0.65, y)
      c.lineTo(x - r * 0.43, y - r * 0.6)
      c.lineTo(x + r * 0.38, y - r * 0.78)
      c.fillStyle = paper
      c.fill()
    }
    c.restore()
  }
  const u = t < 1 ? t : 2 - t
  c.translate((u - 0.5) * 146, -101 - 46 * 4 * u * (1 - u))
  c.rotate(phase * 4)
  c.fillStyle = ink
  c.fillRect(-5, -5, 10, 10)
}

const partyClocks = new WeakMap<CanvasRenderingContext2D, { start: number; last: number; alpha: number }>()
const bursts = ['sphere', 'rings', 'willow', 'butterflies', 'sphere', 'dragon'] as const

// Sparks are drawn in map ink. Launch one at a time from the party field
// and let the last embers fall as the next rocket rises.
function partyFireworks(c: CanvasRenderingContext2D, v: View, time: number, still: boolean) {
  const [x, y] = screen(v, [633.65, 304.6])
  let clock = partyClocks.get(c)
  if (still || v.scale < 0.75 * 44 || x < -260 || x > v.width + 260 || y < -260 || y > v.height + 260) {
    partyClocks.delete(c)
    return false
  }
  const awake = v.scale >= 0.9 * 44
  if (!clock) {
    if (!awake) return false
    clock = { start: time, last: time, alpha: 0 }
    partyClocks.set(c, clock)
  }
  // Between the two zoom thresholds let an existing burst fade out, but
  // don't begin a new show until the reader zooms back to the party.
  const fade = clamp(time - clock.last, 0, 100) / 1100
  clock.last = time
  clock.alpha = clamp(clock.alpha + (awake ? fade : -fade))
  if (!awake && !clock.alpha) {
    partyClocks.delete(c)
    return false
  }
  const strength = clock.alpha
  const elapsed = (time - clock.start) / 1000
  const latest = Math.floor(elapsed / 1.9)
  const noise = (n: number) => {
    const value = Math.sin(127.1 * n) * 43758.5453
    return value - Math.floor(value)
  }
  c.save()
  c.translate(x + 52, y + 30)
  c.fillStyle = c.strokeStyle = ink
  c.lineCap = 'round'
  const dot = (dx: number, dy: number, radius: number, opacity: number) => {
    c.globalAlpha = strength * opacity
    c.beginPath()
    c.arc(dx, dy, radius, 0, Math.PI * 2)
    c.fill()
  }
  for (let launch = Math.max(0, latest - 3); launch <= latest; launch++) {
    const age = elapsed - 1.9 * launch
    const burst = bursts[launch % bursts.length]
    const height = burst === 'dragon' ? 120 : 112 + noise(launch + 7) * 50
    const range = burst === 'dragon' ? 40 : 60 + noise(launch + 1) * 110
    const flight = Math.sqrt(height / 35)
    const t = age - flight
    if (t < 0) {
      for (let i = 0; i < 3; i++) {
        const u = (age - i * 0.05) / flight
        if (u >= 0) dot(range * u, height * u * (u - 2) + 1.2 * i, i ? 0.7 : 1.5, i ? 0.45 / i : 1)
      }
      continue
    }
    if (burst === 'dragon') {
      if (t >= 4) continue
      const expand = 1 - (1 - clamp(t / 0.7)) ** 3
      const fall = Math.max(0, t - 2.6)
      const origin = range + 10 * Math.min(t, 2.6)
      const centre = -height - 6 * Math.sin(Math.PI * clamp(t / 2.6)) + 17.5 * fall ** 2
      for (let i = 0; i <= 28; i++) {
        const drift = fall * (noise(i) - 0.5) * 10
        const at = origin + (2 * i - 34) * expand + drift
        const mid = centre + 4 * Math.sin(0.2 * i + 3 * t) * expand
        const alpha = 1 - fall / 1.4
        dot(at, mid, i % 4 ? 0.95 : 1.25, alpha)
        if (i > 9 && i < 23) {
          const span = (22 - i) * expand
          for (const side of [-1, 1]) dot(at, mid + side * span * (1.2 + Math.sin(7 * t)), 1, alpha)
        }
      }
      continue
    }
    // A spark follows a ballistic path with linear drag. Join its present
    // position to the one a short time earlier to draw the fading trail.
    const drift = range / flight / 4
    function ring(count: number, life: number, speed: number, drag: number, gravity: number, offset = 0) {
      if (t > life) return
      const willow = burst === 'willow'
      const sphere = burst === 'sphere'
      const earlier = Math.max(0, t - (willow ? 0.32 : 0.07))
      const run = -Math.expm1(-drag * t) / drag
      const tail = -Math.expm1(-drag * earlier) / drag
      const wind = burst === 'butterflies' ? 0 : willow ? 0.5 * drift : drift
      const fade = 1 - (t / life) ** 1.6
      c.lineWidth = willow ? 1 : 1.2
      for (let i = 0; i < count; i++) {
        let angle = (2 * Math.PI * i) / count + offset
        let velocity = speed
        if (sphere) {
          angle += 0.4 * noise(3 * launch + i)
          velocity *= 0.45 + 0.55 * noise(5 * launch + i)
        } else if (willow) velocity *= 0.8 + 0.2 * noise(launch + i)
        const vx = Math.cos(angle) * velocity + wind
        const vy = Math.sin(angle) * velocity - gravity / drag
        const dx = range + vx * run
        const dy = -height + vy * run + (t * gravity) / drag
        const dim = t > 0.6 * life && noise(Math.floor(20 * elapsed) + launch + i + (count === 14 ? 50 : 0)) < 0.35
        dot(dx, dy, willow ? 0.8 : 1, dim ? fade * 0.2 : fade)
        c.beginPath()
        c.moveTo(range + vx * tail, -height + vy * tail + (earlier * gravity) / drag)
        c.lineTo(dx, dy)
        c.stroke()
      }
    }
    if (burst === 'sphere') ring(26, 1.7, 62, 2.4, 42)
    else if (burst === 'rings') {
      ring(22, 1.8, 66, 2.4, 35)
      ring(14, 1.8, 36, 2.4, 35, 0.2)
    } else if (burst === 'willow') ring(18, 3, 40, 1.6, 77, 0.1)
    else if (t < 3.2) {
      ring(10, 0.6, 30, 3, 21)
      const travel = -Math.expm1(-1.6 * t) / 1.6
      c.globalAlpha = strength * (1 - (t / 3.2) ** 2)
      for (let i = 0; i < 6; i++) {
        const angle = (i * Math.PI) / 3 + 0.5
        const dx = range + 40 * Math.cos(angle) * travel + 4 * Math.sin(3 * t + i)
        const dy = -height + 28 * Math.sin(angle) * travel + 4 * t ** 2
        const wing = 0.3 + 0.7 * Math.abs(Math.sin(14 * t + 1.3 * i))
        for (const side of [-1, 1]) {
          c.beginPath()
          c.moveTo(dx, dy)
          c.lineTo(dx + side * wing * 3.4, dy - 2.6)
          c.lineTo(dx + side * wing * 2.6, dy + 1.4)
          c.fill()
        }
      }
    }
  }
  c.restore()
  return true
}

export function drawDetail(c: CanvasRenderingContext2D, v: View, time: number, still = false) {
  let visible = partyFireworks(c, v, time, still)
  if (v.scale < 26) return false
  if (still) time = 1000
  for (const [at, kind] of details) {
    const [x, y] = screen(v, at)
    if (x < 0 || x > v.width || y < 0 || y > v.height) continue
    visible = true
    c.save()
    c.translate(x, y)
    c.globalAlpha = clamp((v.scale - 26) / 12)
    c.strokeStyle = ink
    c.lineWidth = 1.5
    c.lineCap = 'round'
    const phase = time * 0.001
    if (kind === 'lights') {
      for (let i = 0; i < 4; i++) {
        const t = (phase * 0.42 + i * 0.31) % 1
        const cx = Math.sin(i * 7) * 115,
          cy = i * 25 - 40
        c.save()
        c.translate(cx, cy)
        c.globalAlpha *= Math.sin(t * Math.PI)
        c.fillStyle = '#fff5c2'
        c.shadowColor = '#ffe39b'
        c.shadowBlur = 10
        c.beginPath()
        c.arc(0, 6 * Math.cos(phase + i), 5, 0, Math.PI * 2)
        c.fill()
        c.restore()
      }
    } else if (kind === 'web') {
      c.rotate(0.04 * Math.sin(phase * 2))
      for (let i = 0; i < 10; i++) {
        c.rotate(Math.PI / 5)
        c.beginPath()
        c.moveTo(0, 0)
        c.lineTo(80, 0)
        for (let r = 14; r < 73; r += 15) {
          c.moveTo(r, 0)
          c.quadraticCurveTo(0.72 * r, 0.22 * r, 0.81 * r, 0.588 * r)
        }
        c.stroke()
      }
      c.translate(0, 27 * Math.cos(phase))
      c.fillStyle = ink
      c.beginPath()
      c.ellipse(0, 0, 4, 7, 0, 0, 2 * Math.PI)
      c.fill()
      for (let j = -2; j < 2; j++)
        for (const side of [-1, 1]) {
          c.beginPath()
          c.moveTo(0, j * 2)
          c.lineTo(side * 8, j * 4)
          c.lineTo(side * 12, j * 6 + Math.sin(phase * 5 + j) * 3)
          c.stroke()
        }
    } else if (kind === 'stones') {
      stoneThrow(c, phase, v.scale)
    } else if (kind === 'birds' || kind === 'bees') {
      for (let i = 0; i < 5; i++) {
        const t = phase * 0.5 + i * 2.3
        c.save()
        c.translate(Math.cos(t) * (kind === 'bees' ? 45 : 106), Math.sin(2 * t) * 36 - 52)
        c.fillStyle = ink
        const flap = Math.sin(phase * 5 + i) * 9
        c.beginPath()
        if (kind === 'birds') {
          c.moveTo(-18, flap)
          c.quadraticCurveTo(-12, -11, 0, 0)
          c.quadraticCurveTo(12, -11, 18, flap)
        } else c.ellipse(0, 0, 3, 1.8, t, 0, Math.PI * 2)
        c.stroke()
        if (kind !== 'birds') c.fill()
        c.restore()
      }
    } else if (kind === 'willow') {
      for (let i = -6; i <= 6; i++) {
        c.beginPath()
        c.moveTo(0, 22)
        c.quadraticCurveTo(i * 8, -116, i * 10 + Math.sin(phase + i) * 5, 10)
        c.stroke()
      }
    } else {
      for (let i = 0; i < 5; i++) {
        const t = (phase * 0.3 + i * 0.2) % 1
        c.save()
        c.globalAlpha *= 1 - t
        c.beginPath()
        if (kind === 'smoke') c.arc(Math.sin(t * 7) * 22, -t * 122, 7 + t * 20, 0, Math.PI * 2)
        else c.ellipse(0, 6, 105 * t, 26 * t, 0, 0, Math.PI * 2)
        c.stroke()
        c.restore()
      }
      if (kind === 'barrel') {
        c.translate(0, 3 * Math.sin(phase * 3))
        c.rotate(0.26 * Math.cos(phase * 2))
        c.fillStyle = paper
        c.fillRect(-14, -28, 28, 30)
        c.strokeRect(-14, -28, 28, 30)
        c.beginPath()
        c.ellipse(0, -28, 14, 5, 0, 0, Math.PI * 2)
        c.fill()
        c.stroke()
        for (let i = -12; i < 0; i += 7) c.strokeRect(-14, i, 28, 1)
      }
    }
    c.restore()
  }
  return visible
}
