/**
 * What a person paired between a photo and its scene, as it is kept: the points, which of them are left out of the
 * solve as check points, and the step before, for *Undo*. A pair is a photo pixel and a place with an absolute height;
 * the place may be on terrain, on an outside wall or on a door frame indoors.
 *
 * `readPairs` is the one reader of kept pairs, whichever screen wrote them (the field record of a forestry photo, the
 * browser's copy of a campus set).
 *
 * Free of DOM and network access.
 */
import type { ControlPair } from './controlPose'

export type PointPairs = {
  pairs: ControlPair[]
  /** Ids left out of the solve: check points. */
  off: string[]
}
export const NO_PAIRS: PointPairs = Object.freeze({ pairs: [], off: [] }) as PointPairs

/** Most points kept for one photo. */
export const MAX_POINT_PAIRS = 200

/** Pairs in the solve. */
export const pairsInSolve = ({ pairs, off }: PointPairs) => pairs.filter((pair) => !off.includes(pair.id))

/** A name no pair has. Numbers stay in order and are never used twice while a later point is still there. */
export function nextPairId(pairs: readonly ControlPair[]): string {
  const used = pairs.map((pair) => Number(/^p(\d+)$/.exec(pair.id)?.[1] ?? 0))
  return `p${Math.max(0, ...used) + 1}`
}

export const withPair = (kept: PointPairs, pair: Omit<ControlPair, 'id'>): PointPairs => ({
  ...kept,
  pairs: [...kept.pairs, { ...pair, id: nextPairId(kept.pairs) }],
})

export const withoutPair = (kept: PointPairs, id: string): PointPairs => ({
  pairs: kept.pairs.filter((pair) => pair.id !== id),
  off: kept.off.filter((other) => other !== id),
})

/** A mark moved on the photo; its place in the scene stays. */
export const withPixel = (kept: PointPairs, id: string, pixel: [number, number]): PointPairs => ({
  ...kept,
  pairs: kept.pairs.map((pair) => (pair.id === id ? { ...pair, pixel } : pair)),
})

export const withPairOn = (kept: PointPairs, id: string, on: boolean): PointPairs => ({
  ...kept,
  off: on ? kept.off.filter((other) => other !== id) : [...new Set([...kept.off, id])],
})

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** Kept pairs, each point left out when it does not read. Null when nothing readable was kept. */
export function readPairs(raw: unknown): PointPairs | null {
  const value = raw as { pairs?: unknown; off?: unknown } | null
  if (!value || typeof value !== 'object' || !Array.isArray(value.pairs)) return null
  const seen = new Set<string>()
  const pairs = value.pairs.slice(0, MAX_POINT_PAIRS).flatMap((entry): ControlPair[] => {
    const p = entry as Partial<ControlPair> | null
    if (!p || typeof p.id !== 'string' || !p.id || p.id.length > 60 || seen.has(p.id)) return []
    if (!Array.isArray(p.pixel) || !finite(p.pixel[0]) || !finite(p.pixel[1])) return []
    if (!finite(p.lng) || !finite(p.lat) || !finite(p.elevation)) return []
    if (Math.abs(p.lng) > 180 || Math.abs(p.lat) > 90) return []
    seen.add(p.id)
    return [{ id: p.id, pixel: [p.pixel[0], p.pixel[1]], lng: p.lng, lat: p.lat, elevation: p.elevation }]
  })
  if (!pairs.length) return null
  const off = Array.isArray(value.off) ? value.off.filter((id): id is string => seen.has(id as string)) : []
  return { pairs, off: [...new Set(off)] }
}
