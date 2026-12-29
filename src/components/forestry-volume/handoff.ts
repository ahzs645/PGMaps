/**
 * An area handed from any map's *Volume of an area* tool to the timber volume page, which opens in a
 * new tab: kept in this browser for a few minutes, taken once. Storage may be missing or full; the
 * handoff then simply does not happen.
 */
import type { Shape } from '@/lib/geo/albersOverlay'

const KEY = 'pgmaps-timber-volume-handoff'
const FRESH_MS = 10 * 60 * 1000

export interface HandedArea {
  name: string
  shape: Shape
}

export function handOffArea(area: HandedArea, now = Date.now()) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...area, at: now }))
  } catch {
    /* No storage: the page opens without the area. */
  }
}

export function takeHandedArea(now = Date.now()): HandedArea | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    localStorage.removeItem(KEY)
    const v = JSON.parse(raw) as Partial<HandedArea & { at: number }>
    const type = v.shape?.type
    if (typeof v.at !== 'number' || now - v.at > FRESH_MS || (type !== 'Polygon' && type !== 'MultiPolygon'))
      return null
    return { name: typeof v.name === 'string' ? v.name : 'Handed area', shape: v.shape! }
  } catch {
    return null
  }
}
