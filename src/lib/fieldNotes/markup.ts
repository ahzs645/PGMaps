/** Road Design and Field share the portable MapNote vocabulary. A mark on a photo uses the
 * same primitives, with unit-square coordinates and identity/order supplied by the photo. */
import type { Alignment, Capture } from './alignment'
import { MAP_NOTE_COLORS, arrowHead, type MapNote } from './mapNotes'
import type { LngLat } from '@/lib/geo/mapSketch'
export { arrowHead }
export const palette: { value: string; label: string }[] = MAP_NOTE_COLORS.map((value, i) => ({
  value,
  label: ['Rose', 'Blue', 'Green', 'Amber', 'Purple', 'Ink'][i],
}))
export const photoTools = ['Pen', 'Arrow', 'Text', 'Line', 'Area', 'Edit'] as const
export type Tool = (typeof photoTools)[number]
export type Mark = Pick<MapNote, 'kind' | 'color' | 'text' | 'arrow' | 'points'> & { size?: number }
export type Ink = (LngLat[] | Mark)[]
export const maxStrokes = 80
export const maxSamples = 600
export const maxPhotos = 4
export type Attachment<K extends 'photo' | 'image'> = Record<K, string> & {
  caption?: string
  ink?: Ink
  capture?: Capture
  alignment?: Alignment
}
export function photos<K extends 'image' | 'photo'>(
  key: K,
  data: Partial<Attachment<K>> & { morePhotos?: Attachment<K>[] },
): Attachment<K>[] {
  const first = data[key]
  return first
    ? [
        {
          [key]: first,
          caption: data.caption,
          ink: data.ink,
          capture: data.capture,
          alignment: data.alignment,
        } as unknown as Attachment<K>,
        ...(data.morePhotos ?? []),
      ]
    : []
}
export function album<K extends 'image' | 'photo'>(key: K, list: Attachment<K>[]) {
  return {
    [key]: list[0]?.[key],
    caption: list[0]?.caption,
    ink: list[0]?.ink,
    capture: list[0]?.capture,
    alignment: list[0]?.alignment,
    morePhotos: list.length > 1 ? list.slice(1) : undefined,
  } as Partial<Attachment<K>> & { morePhotos?: Attachment<K>[] }
}
export const validColor = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
export function validInk(lines: Ink) {
  return (
    Array.isArray(lines) &&
    lines.length <= maxStrokes &&
    lines.every((line) => {
      const legacy = Array.isArray(line)
      const points = legacy ? line : line?.points
      if (
        !Array.isArray(points) ||
        !points.length ||
        points.length > maxSamples ||
        !points.every(
          (p) => Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
        )
      )
        return false
      if (legacy) return true
      if (
        !validColor(line.color) ||
        typeof line.text !== 'string' ||
        line.text.length > 100 ||
        Object.keys(line).some((k) => !['kind', 'points', 'color', 'text', 'arrow', 'size'].includes(k)) ||
        (line.size !== undefined &&
          (line.kind !== 'pin' || !Number.isFinite(line.size) || line.size < 0.25 || line.size > 4)) ||
        (line.arrow !== undefined && (typeof line.arrow !== 'boolean' || line.kind !== 'line'))
      )
        return false
      return line.kind === 'pin'
        ? points.length === 1 && !!line.text.trim()
        : line.kind === 'sketch' ||
            (line.kind === 'line' && points.length >= 2) ||
            (line.kind === 'area' && points.length >= 3)
    })
  )
}
export function mark(tool: Tool, color: string, text: string, points: LngLat[]): Mark {
  if (tool === 'Text') return { kind: 'pin', points: points.slice(0, 1), text: text.trim(), color }
  if (tool === 'Arrow' || tool === 'Line')
    return { kind: 'line', points: [points[0], points.at(-1)!], text: '', color, arrow: tool === 'Arrow' }
  return { kind: tool === 'Area' ? 'area' : 'sketch', points, text: '', color }
}
export const asMark = (v: Ink[number]): Mark => (Array.isArray(v) ? mark('Pen', '#d32727', '', v) : v)
/** Scale around the centre and translate without distorting a stroke at the edge. */
export function transformMark(m: Mark, dx: number, dy: number, scale = 1): Mark {
  if (m.kind === 'pin' && scale !== 1) return { ...m, size: Math.max(0.25, Math.min(4, (m.size ?? 1) * scale)) }
  const axis = (dim: 0 | 1, delta: number) => {
    const values = m.points.map((p) => p[dim])
    const lo = Math.min(...values),
      hi = Math.max(...values)
    return { span: hi - lo, mid: (hi + lo) / 2, delta }
  }
  const bounds = [axis(0, dx), axis(1, dy)]
  const factor = Math.min(scale, ...bounds.map((b) => 1 / Math.max(b.span, 1e-8)))
  const at = (p: LngLat, dim: 0 | 1) => {
    const { span, mid, delta } = bounds[dim]
    const pad = (span * factor) / 2
    const centre = Math.max(pad, Math.min(1 - pad, mid + delta))
    return Math.max(0, Math.min(1, centre + (p[dim] - mid) * factor))
  }
  return { ...m, points: m.points.map((p) => [at(p, 0), at(p, 1)]) }
}
