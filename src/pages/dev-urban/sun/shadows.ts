import clipping, { type MultiPolygon } from 'polygon-clipping'
import { buildingHeightM, shadowSweep, type SolarPosition } from '@pgmaps/geo-toolkit/planning'
import { openGround } from '../ground'
import type { StudyReply } from '../useStudyWorker'
import type { SiteBuilding } from '../types'

export const MIN_ELEVATION = 5

export interface ShadeInput {
  site: GeoJSON.Polygon
  buildings: Pick<SiteBuilding, 'geometry' | 'heightM' | 'floors'>[]
  floorHeightM: number
  sun: SolarPosition
}

/** Geometry on the flat ground between mapped footprints. Overlapping wall
 * projections contribute once, even where different buildings cast shade. */
export function studyShade({ site, buildings, floorHeightM, sun }: ShadeInput) {
  if (sun.altitude < MIN_ELEVATION) throw RangeError(`Choose a sun elevation of at least ${MIN_ELEVATION}°.`)
  const { open, area } = openGround(site, buildings)
  const walls: MultiPolygon = []
  let supplied = 0
  let estimated = 0
  let longestM: number | null = null
  for (const building of buildings) {
    const height = buildingHeightM(building, floorHeightM)
    if (height === null) continue
    if (height === building.heightM) supplied++
    else estimated++
    const { lengthM, faces } = shadowSweep(building.geometry, height, sun)
    longestM = Math.max(longestM ?? 0, lengthM)
    walls.push(...faces)
  }

  // Each clipping input is a set of polygons. An intersection with the set of
  // all sweeps dissolves overlaps while cutting off everything outside the site.
  const shaded = open.length && walls.length ? clipping.intersection(open, walls) : []
  const geometry: GeoJSON.MultiPolygon = { type: 'MultiPolygon', coordinates: shaded }
  return {
    geometry,
    openM2: area(open),
    shadedM2: longestM === null ? null : area(shaded),
    longestM,
    supplied,
    estimated,
    missing: buildings.length - supplied - estimated,
  }
}

export type ShadeResult = ReturnType<typeof studyShade>
export type ShadeResponse = StudyReply<ShadeResult>
