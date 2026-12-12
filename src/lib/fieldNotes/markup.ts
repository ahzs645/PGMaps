/** Road Design and Field share the portable MapNote vocabulary. A mark on a photo uses the
 * same primitives, with unit-square coordinates and identity/order supplied by the photo. */
import { MAP_NOTE_COLORS, arrowHead, type MapNote } from './mapNotes'
import type { LngLat } from '@/lib/geo/mapSketch'
export { arrowHead }
export const palette: { value: string; label: string }[] = MAP_NOTE_COLORS.map((value, i) => ({
  value,
  label: ['Rose', 'Blue', 'Green', 'Amber', 'Purple', 'Ink'][i],
}))
export const photoTools = ['Pen', 'Arrow', 'Text', 'Line', 'Area'] as const
export type Tool = (typeof photoTools)[number]
export type Mark = Pick<MapNote, 'kind' | 'color' | 'text' | 'arrow' | 'points'>
export type Ink = (LngLat[] | Mark)[]
export const maxStrokes = 80
export const maxSamples = 600
export const maxPhotos = 4
export type Attachment<K extends 'photo' | 'image'> = Record<K, string> & { caption?: string; ink?: Ink }
export function photos<K extends 'image' | 'photo'>(
  key: K,
  data: Partial<Attachment<K>> & { morePhotos?: Attachment<K>[] },
): Attachment<K>[] {
  const first = data[key]
  return first
    ? [{ [key]: first, caption: data.caption, ink: data.ink } as unknown as Attachment<K>, ...(data.morePhotos ?? [])]
    : []
}
export function album<K extends 'image' | 'photo'>(key: K, list: Attachment<K>[]) {
  return {
    [key]: list[0]?.[key],
    caption: list[0]?.caption,
    ink: list[0]?.ink,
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
        Object.keys(line).some((k) => !['kind', 'points', 'color', 'text', 'arrow'].includes(k)) ||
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
