/**
 * An imported volume layer of polygons (a licensee's or an enhanced inventory's stands, an AVAST
 * LiDAR volume layer) over an area: each polygon clipped to the area in BC Albers and summed as
 * Σ(piece ha × m³/ha) from the field the person names. A polygon whose field is empty or not a
 * number is missing ground, never zero. Overlapping polygons are counted once, the first in the file
 * keeping the ground (said in `partial`). DOM and network free.
 */
import { area, intersection, robust, SQ_M_PER_HA, toAlbers, toLngLat, union, type Shape } from '@/lib/geo/albersOverlay'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import type { VolumeEstimate, VolumeQuantity } from './types'

/** The numeric fields a layer could hold volume per hectare in, most likely first. */
export function volumeFieldCandidates(features: readonly GeoJSON.Feature[]): string[] {
  const counts = new Map<string, number>()
  for (const f of features.slice(0, 500))
    for (const [k, v] of Object.entries(f.properties ?? {}))
      if (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))))
        counts.set(k, (counts.get(k) ?? 0) + 1)
  const score = (k: string) => (/vol|m3|gsv|cubic/i.test(k) ? 0 : /ha$/i.test(k) ? 1 : 2)
  return [...counts.keys()].sort((a, b) => score(a) - score(b) || (counts.get(b) ?? 0) - (counts.get(a) ?? 0))
}

const numeric = (v: unknown) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) && n >= 0 ? n : null
}

export interface PolygonPiece {
  geometry: Shape
  areaHa: number
  density: number | null
}

export function polygonEstimate(
  shape: Shape,
  features: readonly GeoJSON.Feature[],
  field: string,
  options: { label: string; quantity: VolumeQuantity; definition: string; source: string; dates?: string[] },
): { estimate: VolumeEstimate; pieces: PolygonPiece[] } {
  const target = toAlbers(shape)
  const areaHa = area(target) / SQ_M_PER_HA
  const pieces: PolygonPiece[] = []
  let taken = null as ReturnType<typeof union>
  let overlapHa = 0,
    totalM3 = 0,
    supportedHa = 0,
    emptyHa = 0
  for (const f of features) {
    const g = f.geometry
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) continue
    let inside = intersection(target, toAlbers(g))
    if (!inside) continue
    if (taken) {
      const before = area(inside)
      const rest = robust((x, y) => OverlayOp.difference(x, y), inside, taken)
      inside = rest.isEmpty() || !(rest.getArea() > 0) ? null : rest
      overlapHa += (before - area(inside)) / SQ_M_PER_HA
      if (!inside) continue
    }
    taken = taken ? union([taken, inside]) : inside
    const ha = area(inside) / SQ_M_PER_HA
    const density = numeric(f.properties?.[field])
    pieces.push({ geometry: toLngLat(inside), areaHa: ha, density })
    if (density === null) emptyHa += ha
    else {
      totalM3 += density * ha
      supportedHa += ha
    }
  }
  const partial: string[] = []
  if (overlapHa > 0.005) partial.push(`${overlapHa.toFixed(2)} ha where polygons overlap was counted once.`)
  if (emptyHa > 0.005) partial.push(`${emptyHa.toFixed(2)} ha of polygons have no number in ${field}.`)
  return {
    pieces,
    estimate: {
      methodId: 'bc_evri_lefi_volume_import',
      label: options.label,
      quantity: options.quantity,
      definition: options.definition,
      evidence: 'imported',
      totalM3: supportedHa > 0 ? totalM3 : null,
      supportedHa,
      areaHa,
      missingHa: Math.max(0, areaHa - supportedHa),
      excluded: [],
      partial,
      dates: options.dates ?? [],
      source: options.source,
    },
  }
}
