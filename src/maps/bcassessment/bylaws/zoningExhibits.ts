import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import BufferOp from 'jsts/org/locationtech/jts/operation/buffer/BufferOp.js'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import { area, intersection, robust, toAlbers, toLngLat, union, type Shape } from '@/lib/geo/albersOverlay'
import records from '../../../../packages/legal-rules/spatial/prince-george-zoning-exhibits.json'
import { boundsOf, type CityFeature } from './cityLayers'
import { alignmentTolerance, AREA_EPSILON, measure } from './measure'
import type { OverlayResult } from './screen'
import type { OverlaySource } from './sources'

export interface ZoningExhibit {
  number: string
  subject: string
  adopted: string
  expected: string
  method: 'native' | 'cadastre' | 'trace'
  source: string
  adoptionSource: string | null
  edgeReviewMetres: number
  scopeNote?: string
  scopeReview?: boolean
  geometry: Shape
}

export const ZONING_EXHIBITS = (records as ZoningExhibit[]).map((entry) => ({
  ...entry,
  id: `zoning-exhibit-${entry.number}-${entry.expected}`,
  extent: boundsOf(entry.geometry),
}))
export const MAPPED_AMENDMENT_NUMBERS = new Set(ZONING_EXHIBITS.map(({ number }) => number))

export function zoningExhibitSource(id: string): OverlaySource | undefined {
  const exhibit = ZONING_EXHIBITS.find((entry) => entry.id === id)
  if (!exhibit) return undefined
  return {
    id,
    label: `${exhibit.subject} · Bylaw ${exhibit.number}`,
    bylaw: { label: `Bylaw ${exhibit.number} · published rezoning exhibit`, url: exhibit.source },
    also: exhibit.adoptionSource
      ? [{ label: 'Council minutes · final adoption', url: exhibit.adoptionSource }]
      : undefined,
  }
}

export function zoningExhibitNumbers(overlays: OverlayResult[]) {
  const visible = new Set(overlays.map(({ id }) => id))
  return [...new Set(ZONING_EXHIBITS.filter(({ id }) => visible.has(id)).map(({ number }) => number))]
}

export function exhibitsForYear(year: string): GeoJSON.Feature[] {
  return ZONING_EXHIBITS.flatMap(({ adopted, geometry }) =>
    year === 'all' || adopted.startsWith(year) ? [{ type: 'Feature', geometry, properties: { precise: true } }] : [],
  )
}

type Exhibit = (typeof ZONING_EXHIBITS)[number]
const methodNote = {
  cadastre: 'The published scan outlines whole legal lots. Current City parcels supply the map outline.',
  native: 'The map shows the rezoning footprint extracted from the original published exhibit.',
  trace: 'The map estimates the split shown on the original scan, registered to the City parcel outline.',
}

/** Newer reviewed exhibits supersede only their common area. A date alone does not replace the older footprint. */
export function reviewExhibitFootprints(
  hits: { exhibit: Exhibit; footprint: Geometry }[],
  currentZoning: CityFeature[] | null,
): OverlayResult[] {
  return hits.map(({ exhibit, footprint }) => {
    const newer = union(
      hits.filter(({ exhibit: item }) => item.adopted > exhibit.adopted).map((item) => item.footprint),
    )
    const comparison = newer ? robust((a, b) => OverlayOp.difference(a, b), footprint, newer) : footprint
    const removed = area(footprint) - area(comparison)
    const summary =
      area(comparison) > AREA_EPSILON && currentZoning ? measure(comparison, currentZoning, 'ZONECODE') : null
    const notes = [exhibit.scopeNote ?? methodNote[exhibit.method]]
    if (removed > AREA_EPSILON) {
      notes.push(
        'A later reviewed exhibit overlaps this area. The current zoning comparison excludes the shared footprint.',
      )
    }
    const rawDifferent =
      summary?.labels.filter(
        ({ name, squareMetres }) =>
          name.toUpperCase() !== exhibit.expected.toUpperCase() && squareMetres > alignmentTolerance(area(comparison)),
      ) ?? []
    const expected = exhibit.expected.toUpperCase()
    const margin = exhibit.edgeReviewMetres
    const inset = rawDifferent.length ? BufferOp.bufferOp(comparison, -margin) : null
    const expectedArea =
      inset && currentZoning
        ? union(
            currentZoning
              .filter(({ properties }) => String(properties.ZONECODE).toUpperCase() === expected)
              .map(({ geometry }) => toAlbers(geometry)),
          )
        : null
    const reviewArea =
      inset && expectedArea
        ? robust((a, b) => OverlayOp.difference(a, b), inset, BufferOp.bufferOp(expectedArea, margin))
        : inset
    const different =
      reviewArea && currentZoning
        ? measure(reviewArea, currentZoning, 'ZONECODE').labels.filter(
            ({ name, squareMetres }) =>
              name.toUpperCase() !== expected && squareMetres > alignmentTolerance(area(comparison)),
          )
        : []
    const gap = summary && area(comparison) - summary.squareMetres > alignmentTolerance(area(comparison))
    if (different.length) {
      notes.push(
        `Beyond the ${margin} m edge margin, City Schedule A GIS shows ${different.map(({ name }) => name).join(', ')} where the amendment specifies ${exhibit.expected}. Check later amendments and the current zoning record.`,
      )
    } else if (rawDifferent.length) {
      notes.push(
        `The zoning differences fall within the ${margin} m edge review margin or below the area threshold outside it.`,
      )
    }
    if (gap) notes.push('The current zoning layer leaves part of the exhibit unclassified.')
    if (!currentZoning) notes.push('The current City zoning layer is unavailable for comparison.')
    const needsReview = different.length > 0 || !!gap || !currentZoning || !!exhibit.scopeReview
    return {
      id: exhibit.id,
      status: needsReview ? 'review' : 'mapped',
      ...(different.length ? { zoneDiscrepancy: different.map(({ name }) => name) } : {}),
      squareMetres: area(footprint),
      labels: summary?.labels ?? [],
      geometry: toLngLat(footprint),
      notes,
    }
  })
}

export function screenZoningExhibits(parcel: Geometry, shape: Shape, currentZoning: CityFeature[] | null) {
  const [west, south, east, north] = boundsOf(shape)
  const hits = ZONING_EXHIBITS.flatMap((exhibit) => {
    const [x0, y0, x1, y1] = exhibit.extent
    if (x0 > east || x1 < west || y0 > north || y1 < south) return []
    const footprint = intersection(parcel, toAlbers(exhibit.geometry))
    return footprint && area(footprint) > AREA_EPSILON ? [{ exhibit, footprint }] : []
  })
  return reviewExhibitFootprints(hits, currentZoning)
}
