import clipping, { type MultiPolygon } from 'polygon-clipping'
import { metersPerDegree, polygonBounds } from '@pgmaps/geo-toolkit/calculations'
import { multiPolygonArea, toMultiPolygon } from '../dev-avast/geometry'
import type { SiteBuilding } from './types'

const VERTEX_LIMIT = 8_000

type Footprints = readonly Pick<SiteBuilding, 'geometry'>[]

/** Work in one local scale for the entire overlay. Summing areas already measured
 * at different centre latitudes would report false overlaps on adjacent roofs. */
export function openGround(site: GeoJSON.Polygon, buildings: Footprints) {
  const [, south, , north] = polygonBounds(site)
  const scale = metersPerDegree((south + north) / 2)
  const area = (polygons: MultiPolygon) => multiPolygonArea(polygons) * scale.lng * scale.lat
  const mask = toMultiPolygon(site)
  const records: MultiPolygon[] = []
  let vertices = site.coordinates.reduce((sum, ring) => sum + ring.length, 0)
  for (const { geometry } of buildings) {
    const parts = toMultiPolygon(geometry)
    for (const polygon of parts) for (const ring of polygon) vertices += ring.length
    if (vertices > VERTEX_LIMIT)
      throw RangeError('Choose a smaller site. Ground calculations support up to 8,000 site and footprint vertices.')
    records.push(parts)
  }
  // A single difference subtracts the union, even where buildings overlap.
  // A footprint with no height still occupies ground.
  const open = records.length ? clipping.difference(mask, records.flat()) : mask
  return { open, mask, records, area }
}

function groundMetrics(site: GeoJSON.Polygon, buildings: Footprints) {
  const { open, mask, records, area } = openGround(site, buildings)
  const siteM2 = area(mask)
  if (!(siteM2 > 0)) throw RangeError('Ground measurements require a site with positive area.')
  const uncoveredM2 = Math.min(siteM2, area(open))
  const coveredM2 = siteM2 - uncoveredM2
  const total = records.reduce((sum, parts) => sum + area(clipping.intersection(mask, parts)), 0)
  const extra = total - coveredM2
  // Roundoff from clipping and subtracting two large areas is not evidence of overlap.
  const repeatedM2 = extra > Math.max(1e-6, siteM2 * 1e-10) ? extra : 0
  return { coveredM2, uncoveredM2, repeatedM2, netCoverage: coveredM2 / siteM2 }
}

export interface GroundInput {
  site: GeoJSON.Polygon
  baseline: Footprints
  proposed: Footprints
}

export type GroundResult = ReturnType<typeof groundMetrics> | { error: string }

/** A failed or oversized proposal must not replace a measured baseline with zero. */
export function compareGround({ site, baseline, proposed }: GroundInput) {
  function measure(records: Footprints): GroundResult {
    try {
      return groundMetrics(site, records)
    } catch (error) {
      return {
        error: error instanceof RangeError ? error.message : 'Could not combine these footprints. Try a smaller site.',
      }
    }
  }
  const existing = measure(baseline)
  return { existing, proposed: baseline === proposed ? existing : measure(proposed) }
}

export type GroundComparison = ReturnType<typeof compareGround>
