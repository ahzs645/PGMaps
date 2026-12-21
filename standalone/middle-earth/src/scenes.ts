import { clamp, screen, type Point, type View } from './model'
import { ink, paper, vermilion } from './terrain'

// Small animated details tied to sheet coordinates. The reader can find these
// by exploring or by advancing to a chapter with a close-up.
const details: [Point, string][] = [
  [[633.65, 304.6], 'sparks'],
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

export function drawDetail(c: CanvasRenderingContext2D, v: View, time: number) {
  if (v.scale < 26) return false
  let visible = false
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
    if (kind === 'sparks' || kind === 'lights') {
      for (let i = 0; i < 4; i++) {
        const t = (phase * 0.42 + i * 0.31) % 1
        const cx = Math.sin(i * 7) * 115,
          cy = kind === 'sparks' ? -90 + i * 16 : i * 25 - 40
        c.save()
        c.translate(cx, cy)
        c.globalAlpha *= Math.sin(t * Math.PI)
        c.fillStyle = '#fff5c2'
        c.shadowColor = '#ffe39b'
        c.shadowBlur = 10
        if (kind === 'lights') {
          c.beginPath()
          c.arc(0, 6 * Math.cos(phase + i), 5, 0, Math.PI * 2)
          c.fill()
        } else {
          c.strokeStyle = i % 2 ? vermilion : '#fff5c2'
          c.lineWidth = 2
          for (let j = 0; j < 16; j++) {
            c.rotate(Math.PI / 8)
            c.beginPath()
            c.moveTo(t * 44, 0)
            c.lineTo(t * 56, 0)
            c.stroke()
          }
        }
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
