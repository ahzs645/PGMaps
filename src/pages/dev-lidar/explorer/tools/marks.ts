import { SKETCH_COLOR } from '@/lib/geo/mapSketch'
import type { Coordinates } from '../cloud'
import type { SceneMeasure } from './measure'
import type { Stop } from './notes'

/** Lines and numbered pins that lie over the scene, in its own metres. They are never hidden by the returns. */
export interface Marks {
  lines: { points: Coordinates[]; dashed?: boolean; filled?: boolean }[]
  pins: { id: string; at: Coordinates; label: string; note?: boolean }[]
}
export type Project = (at: Coordinates) => [number, number] | null

const ARC = 16
/** A small arc between the two sides of an angle. */
function arc([a, b, c]: Coordinates[]): Coordinates[] {
  const side = (to: Coordinates) => {
    const d = [0, 1, 2].map((i) => to[i] - b[i])
    return { d, length: Math.hypot(...d) }
  }
  const p = side(a),
    q = side(c)
  const r = Math.min(p.length, q.length) * 0.3
  if (!r) return []
  return Array.from({ length: ARC + 1 }, (_, i) => {
    const t = i / ARC
    const mixed = [0, 1, 2].map((k) => (p.d[k] / p.length) * (1 - t) + (q.d[k] / q.length) * t)
    const length = Math.hypot(...mixed) || 1
    return [0, 1, 2].map((k) => b[k] + (mixed[k] / length) * r) as Coordinates
  })
}

export function sceneMarks(
  measure: Pick<SceneMeasure, 'state'>,
  stops: readonly Stop[] = [],
  /** The edge of the place where trees are looked for. */
  ring: Coordinates[] | null = null,
): Marks {
  const { shape, points, mode } = measure.state
  const marks: Marks = {
    lines: ring ? [{ points: ring }] : [],
    pins: [
      ...stops.flatMap((stop, i) =>
        stop.at ? [{ id: stop.id, at: stop.at, label: String(i + 1), note: true as const }] : [],
      ),
      ...points.map((at, i) => ({ id: 'point-' + i, at, label: String(i + 1) })),
    ],
  }
  if (points.length < 2) return marks
  if (shape === 'polygon' && points.length > 2) {
    marks.lines.push({ points: [...points, points[0]], filled: true, dashed: mode === 'drawing' })
  } else marks.lines.push({ points, dashed: mode === 'drawing' })
  if (shape === 'height') {
    // The height itself, then the level line to the other end.
    const [a, b] = points
    const corner: Coordinates = [b[0], b[1], a[2]]
    marks.lines.pop()
    marks.lines.push({ points: [corner, b] }, { points: [a, corner], dashed: true })
  }
  if (shape === 'angle' && points.length === 3) marks.lines.push({ points: arc(points) })
  return marks
}

/** Where each line and pin falls in the picture. A piece behind the eye is left out. */
export function placeMarks(marks: Marks, project: Project) {
  return {
    paths: marks.lines.map(({ points }) => {
      let d = '',
        joined = false
      for (const point of points) {
        const at = project(point)
        if (at) d += (joined ? 'L' : 'M') + at[0].toFixed(1) + ' ' + at[1].toFixed(1)
        joined = !!at
      }
      return d
    }),
    pins: marks.pins.map(({ at }) => project(at)),
  }
}

export const LINE = { width: 2.5, halo: 4.5, dash: [6, 4] }

/** The saved picture with the same marks. `width` is how wide the scene is on the page, in CSS pixels. */
export async function drawMarks(picture: Blob, marks: Marks, project: Project, width: number) {
  if (!marks.lines.length && !marks.pins.length) return picture
  const placed = placeMarks(marks, project)
  const bitmap = await createImageBitmap(picture)
  const canvas = document.createElement('canvas')
  try {
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('The marks could not be drawn on the picture.')
    ctx.drawImage(bitmap, 0, 0)
    ctx.scale(bitmap.width / width, bitmap.width / width)
    ctx.lineJoin = ctx.lineCap = 'round'
    placed.paths.forEach((d, i) => {
      const path = new Path2D(d)
      const { dashed, filled } = marks.lines[i]
      if (filled) {
        ctx.globalAlpha = 0.16
        ctx.fillStyle = SKETCH_COLOR
        ctx.fill(path)
      }
      ctx.globalAlpha = 0.75
      ctx.setLineDash([])
      ctx.strokeStyle = 'white'
      ctx.lineWidth = LINE.halo
      ctx.stroke(path)
      ctx.globalAlpha = 1
      ctx.setLineDash(dashed ? LINE.dash : [])
      ctx.strokeStyle = SKETCH_COLOR
      ctx.lineWidth = LINE.width
      ctx.stroke(path)
    })
    ctx.setLineDash([])
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '600 12px system-ui, sans-serif'
    placed.pins.forEach((at, i) => {
      if (!at) return
      ctx.beginPath()
      ctx.arc(at[0], at[1], 10, 0, 2 * Math.PI)
      ctx.fillStyle = marks.pins[i].note ? NOTE_COLOR : SKETCH_COLOR
      ctx.fill()
      ctx.strokeStyle = 'white'
      ctx.lineWidth = 2
      ctx.stroke()
      ctx.fillStyle = 'white'
      ctx.fillText(marks.pins[i].label, at[0], at[1] + 0.5)
    })
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('PNG encoding failed.'))), 'image/png'),
    )
  } finally {
    bitmap.close()
  }
}

/** Teal 700, the colour of the explorer's own controls. Measurements are orange on every map. */
export const NOTE_COLOR = '#0f766e'
