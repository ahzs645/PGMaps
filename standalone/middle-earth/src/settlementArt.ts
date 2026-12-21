import type { Point } from './model'
import { smooth } from './surveyText'

export type SettlementArt =
  | { kind: 'hedge' | 'garden'; path: string; points: Point[] }
  | {
      kind: 'hill'
      path: string
      fill: string
      crowns: [number, number, number][]
      width: number
      z0: number
      z1: number
    }

const paths = new WeakMap<SettlementArt, { pen: Path2D; wash?: Path2D }>()

function strokes(art: SettlementArt) {
  const cached = paths.get(art)
  if (cached) return cached
  const pen = new Path2D(art.path)
  let wash
  if (art.kind === 'hill') {
    wash = new Path2D(art.fill)
    for (const [x, y, radius] of art.crowns) {
      wash.moveTo(x + radius, y)
      wash.arc(x, y, radius, 0, Math.PI * 2)
    }
  }
  paths.set(art, { pen, wash })
  return { pen, wash }
}

// Hedges are open runs of ink, even though the survey stores them with
// polygonal features. Joining the last point to the first cuts across homes.
export function settlementArt(c: OffscreenCanvasRenderingContext2D, art: SettlementArt, z: number, ink: string) {
  const alpha = c.globalAlpha
  if (art.kind === 'hill' && z <= art.z0) return
  const { pen, wash } = strokes(art)
  c.save()
  c.fillStyle = c.strokeStyle = ink
  c.lineCap = 'round'
  if (art.kind === 'hill') {
    c.globalAlpha = alpha * smooth(art.z0, art.z1, z)
    if (wash) c.fill(wash)
    c.lineWidth = Math.min(art.width, 1.6 / z)
    c.stroke(pen)
  } else {
    const garden = art.kind === 'garden'
    c.globalAlpha = alpha * (garden ? 0.5 : 0.62)
    c.lineWidth = (garden ? 0.85 : 1.15) / z
    c.stroke(pen)
    if (art.points.length && 0.9 * z >= 22) {
      const radius = 1.1 / z
      c.globalAlpha = alpha * 0.7
      c.beginPath()
      for (const [x, y] of art.points) {
        c.moveTo(x + radius, y)
        c.arc(x, y, radius, 0, Math.PI * 2)
      }
      c.fill()
    }
  }
  c.restore()
}
