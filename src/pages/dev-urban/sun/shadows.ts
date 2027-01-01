import clipping, { type MultiPolygon } from 'polygon-clipping'
import { buildingHeightM, shadowSweep, type SolarPosition } from '@pgmaps/geo-toolkit/planning'
import { openGround } from '../ground'
import type { StudyReply } from '../useStudyWorker'
import type { SiteBuilding } from '../types'

export const MIN_ELEVATION = 5

export interface GroundScene {
  site: GeoJSON.Polygon
  buildings: Pick<SiteBuilding, 'geometry' | 'heightM' | 'floors'>[]
  floorHeightM: number
}

export interface ShadeInput extends GroundScene {
  sun: SolarPosition
}

export function prepareGround({ site, buildings, floorHeightM }: GroundScene) {
  const ground = openGround(site, buildings)
  let supplied = 0
  let estimated = 0
  const casts = buildings.flatMap((building) => {
    const height = buildingHeightM(building, floorHeightM)
    if (height === null) return []
    if (height === building.heightM) supplied++
    else estimated++
    return [{ geometry: building.geometry, height }]
  })
  return { ...ground, casts, heights: { supplied, estimated, missing: buildings.length - casts.length } }
}

/** Geometry on the flat ground between mapped footprints. Overlapping wall
 * projections contribute once, even where different buildings cast shade. */
export function studyShade({ sun, ...scene }: ShadeInput) {
  if (sun.altitude < MIN_ELEVATION) throw RangeError(`Choose a sun elevation of at least ${MIN_ELEVATION}°.`)
  const { open, area, casts, heights } = prepareGround(scene)
  const walls: MultiPolygon = []
  let longestM: number | null = null
  for (const { geometry, height } of casts) {
    const { lengthM, faces } = shadowSweep(geometry, height, sun)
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
    ...heights,
  }
}

export type ShadeResult = ReturnType<typeof studyShade>
export type ShadeResponse = StudyReply<ShadeResult>
