import { segmentMetres } from '@/lib/routeTools/geometry'
import { matchTypes, references, type MatchType, type XY } from '../core/observations'
import type { FrameLink } from './links'

export type Sighting = {
  key: string
  time: number
  point: XY
  x: number
  y: number
  title: string
  label: string
  kind: MatchType | 'personal'
  place: string
}

export type Spot = { id: string; point: XY; hits: Sighting[]; graphicOnly: boolean }

/** Group exact subject pins. Several stops can share a pin, and a distant
 * feature in a frame can have its own pin away from the rider. */
export const spotId = ([lng, lat]: XY) => lng + ',' + lat

const personalLabels = { area: 'Personal mark', control: 'Fit point', check: 'Check point' }

export function spotsFor(links: readonly FrameLink[], sampleTimes?: readonly number[]): Spot[] {
  const available = sampleTimes && new Set(sampleTimes)
  const spots = new Map<string, Spot>()
  function add(hit: Sighting) {
    const id = spotId(hit.point)
    let spot = spots.get(id)
    if (!spot) {
      spot = { id, point: hit.point, hits: [], graphicOnly: true }
      spots.set(id, spot)
    }
    // A partial ZIP limits which frames can open. Check the whole reference
    // set and personal marks before calling a place a gap in the footage.
    if (hit.kind !== 'graphic') spot.graphicOnly = false
    if (!available || available.has(hit.time)) spot.hits.push(hit)
  }
  for (const { key, time, point, x, y, title, kind, place } of references)
    add({ key, time, point, x, y, title, kind, place, label: matchTypes[kind] })
  for (const { id, time, point, x, y, title, use } of links)
    add({ key: id, time, point, x, y, title, kind: 'personal', place: title, label: personalLabels[use] })

  const visible = [...spots.values()].filter((spot) => spot.hits.length)
  for (const spot of visible) spot.hits.sort((a, b) => a.time - b.time)
  return visible.sort((a, b) => a.hits[0].time - b.hits[0].time)
}

/** Distance from a chosen map point to each subject or representative area. */
export function byDistance(spots: readonly Spot[], origin: XY) {
  return spots.map((spot) => ({ spot, metres: segmentMetres(origin, spot.point) })).sort((a, b) => a.metres - b.metres)
}

/** The two maps share the same source shape.
 * Keep the subject id for selections during a source change. */
export function subjectPins(spots: readonly Spot[]): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: spots.map((s) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: s.point },
      properties: {
        pin: s.id,
        kind: s.graphicOnly ? 'graphic' : s.hits.some((h) => h.kind === 'personal') ? 'personal' : 'subject',
      },
    })),
  }
}

/** Use the nearest photographed time, preferring a chosen detail only at
 * that time. A tie between cuts stays on the earlier frame. */
export function nearbyFrame(hits: readonly Sighting[], time: number, preferred = '') {
  let nearest: Sighting | undefined
  let delta = Infinity
  for (const hit of hits) {
    const d = Math.abs(hit.time - time)
    if (
      d < delta ||
      (nearest && d === delta && (hit.time < nearest.time || (hit.time === nearest.time && hit.key === preferred)))
    ) {
      nearest = hit
      delta = d
    }
  }
  return nearest
}

/** Use the same film clock for a live movie and a partial still library. */
export function frameIndex(spots: readonly Spot[]) {
  const pins = new Map(spots.map((spot) => [spot.id, spot]))
  const hits = spots.flatMap((spot) => spot.hits).sort((a, b) => a.time - b.time)
  const byKey = new Map(hits.map((hit) => [hit.key, hit]))
  return { spots, pins, hits, byKey }
}
