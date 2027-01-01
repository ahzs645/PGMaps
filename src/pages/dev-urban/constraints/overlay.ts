import bboxClip from '@turf/bbox-clip'
import clipping, { type MultiPolygon } from 'polygon-clipping'
import { polygonAreaMeters, polygonBounds, polygonParts, type PolygonGeometry } from '@pgmaps/geo-toolkit/calculations'
import { bboxesOverlap, toMultiPolygon } from '../../dev-avast/geometry'
import type { BBox, StudyBuilding } from '../types'
import type { ConstraintInput } from './model'

const EPS_M2 = 1e-6

/** A flood polygon has over 110,000 points. Crop each part to a padded box
 * before the exact overlay so any degenerate box edges fall outside the site. */
function localParts(geometry: PolygonGeometry, bounds: BBox): MultiPolygon {
  const rings = polygonParts(geometry)
  if (
    !rings.length ||
    rings.some(
      (polygon) =>
        !polygon.length ||
        polygon.some((ring) => {
          const last = ring[ring.length - 1]
          return ring.length < 4 || ring[0][0] !== last[0] || ring[0][1] !== last[1]
        }),
    )
  )
    throw RangeError('The planning layer contains an incomplete polygon.')
  if (!bboxesOverlap(polygonBounds(geometry), bounds)) return []
  if (!(polygonAreaMeters(geometry) > 0)) throw RangeError('The planning layer contains a polygon with no area.')
  const [west, south, east, north] = bounds
  const pad = 1e-5
  const box: BBox = [west - pad, south - pad, east + pad, north + pad]
  const parts: MultiPolygon = []
  for (const coordinates of rings) {
    const part = bboxClip({ type: 'Polygon', coordinates }, box).geometry
    if (part.coordinates.length) parts.push(...toMultiPolygon(part))
  }
  return parts
}

const geometry = (coordinates: MultiPolygon): GeoJSON.MultiPolygon => ({ type: 'MultiPolygon', coordinates })

/** The municipal polygon bounds what can be assessed. Areas outside it
 * never become negative evidence. Measure every result at the same latitude. */
export function clipConstraints({ study, layer, city, source }: ConstraintInput) {
  const [, south, , north] = study.bounds
  const latitude = (south + north) / 2
  const area = (polygons: MultiPolygon) => polygonAreaMeters(geometry(polygons), latitude)
  const site = toMultiPolygon(study.site)
  const totalM2 = area(site)
  if (!(totalM2 > 0)) throw RangeError('Choose a site with positive area.')
  const cityParts = localParts(city, study.bounds)
  const assessed = cityParts.length ? clipping.intersection(site, cityParts) : []
  const assessedM2 = Math.min(totalM2, area(assessed))
  if (assessedM2 <= EPS_M2) return { coverage: 'outside', layer } as const
  const partial = totalM2 - assessedM2 > Math.max(EPS_M2, totalM2 * 1e-10)
  if (!source.features.length) throw RangeError('Planning polygons are missing.')
  const candidates = source.features.flatMap((feature) => localParts(feature.geometry, study.bounds))
  // Treat the full set of polygons as one operand. Each covered patch contributes once.
  const mapped = candidates.length ? clipping.intersection(assessed, candidates) : []
  const rawM2 = Math.min(assessedM2, area(mapped))
  const mappedM2 = rawM2 > EPS_M2 ? rawM2 : 0
  const mask = geometry(mapped)
  const maskBounds = mappedM2 ? polygonBounds(mask) : null

  function inventory(records: readonly StudyBuilding[]) {
    const hits: { id: string; name: string; geometry: GeoJSON.MultiPolygon; areaM2: number }[] = []
    let eligible = 0
    try {
      for (const record of records) {
        const parts = toMultiPolygon(record.geometry)
        if (partial && area(clipping.intersection(parts, assessed)) <= EPS_M2) continue
        eligible++
        if (!maskBounds) continue
        const bounds = polygonBounds(record.geometry)
        if (!bboxesOverlap(maskBounds, bounds)) continue
        const nearby = localParts(mask, bounds)
        if (!nearby.length) continue
        const common = clipping.intersection(parts, nearby)
        const areaM2 = area(common)
        if (areaM2 > EPS_M2) hits.push({ id: record.id, name: record.name, geometry: geometry(common), areaM2 })
      }
      return { hits, eligible }
    } catch {
      // A failed building clip leaves the independently measured site intact.
      return null
    }
  }

  const existing = inventory(study.baseline)
  return {
    layer,
    coverage: partial ? 'partial' : 'full',
    totalM2,
    assessedM2,
    mappedM2,
    share: mappedM2 / assessedM2,
    assessed: geometry(assessed),
    mask: mappedM2 ? mask : null,
    existing,
    proposed: study.baseline === study.proposed ? existing : inventory(study.proposed),
  } as const
}

export type ConstraintResult = ReturnType<typeof clipConstraints>
export type Assessment = Exclude<ConstraintResult, { coverage: 'outside' }>
