import { describe, expect, it } from 'vitest'
import { buildScenePackage } from './scenePackage'
import {
  SCENE_WATER_SOURCES,
  clipRingToBox,
  sceneWaterBox,
  sceneWaterFromReads,
  sceneWaterUrl,
  type Box,
  type SceneWaterRead,
} from './sceneWater'
import { metersPerDegree, pointInPolygon } from './visibility'

const EYE = { lng: -122.5, lat: 53.9 }
const m = metersPerDegree(EYE.lat)
const at = (east: number, north: number): [number, number] => [EYE.lng + east / m.lng, EYE.lat + north / m.lat]
const square = (east: number, north: number, size: number) => [
  at(east, north),
  at(east + size, north),
  at(east + size, north + size),
  at(east, north + size),
  at(east, north),
]
const BOX: Box = sceneWaterBox([...at(-3000, -3000), ...at(3000, 3000)] as Box)

const lake = (id: number, east: number, north: number, size: number) => ({
  type: 'Feature',
  id: `FWA_LAKES_POLY.${id}`,
  properties: { WATERBODY_POLY_ID: id },
  geometry: { type: 'Polygon', coordinates: [square(east, north, size)] },
})
const lakes = [lake(7, 200, 300, 150), lake(3, -900, -400, 300), lake(11, 1200, 800, 80)]
// The sea reaches far past the box: only its part inside is kept.
const sea = {
  type: 'Feature',
  properties: { OBJECTID: 9 },
  geometry: { type: 'MultiPolygon', coordinates: [[square(-20000, -20000, 18500)], [square(50000, 50000, 100)]] },
}

const reads = (lakeOrder: object[], sourceOrder: number[]): SceneWaterRead[] => {
  const payloads: Record<string, unknown> = {
    lakes: { features: lakeOrder, numberMatched: lakeOrder.length },
    rivers: { features: [] },
    manmade: { features: [] },
    ocean: { features: [sea] },
  }
  return sourceOrder.map((i) => ({ source: SCENE_WATER_SOURCES[i], payload: payloads[SCENE_WATER_SOURCES[i].id] }))
}

describe('scene water', () => {
  it('is the same water whatever order DataBC sends it in, and a repeated feature is kept once', () => {
    const one = sceneWaterFromReads(reads(lakes, [0, 1, 2, 3]), BOX)
    const two = sceneWaterFromReads(reads([lakes[2], lakes[0], lakes[1], lakes[0]], [3, 2, 0, 1]), BOX)
    expect(two).toEqual(one)
    // Lakes by id, then the sea's part inside the box.
    expect(one.water).toHaveLength(4)
    expect(one.water[0]).toEqual(lakes[1].geometry)
    expect(one.truncated).toEqual([])
  })

  it('clips the sea to the box and keeps it a mask: inside points stay sea, outside points never are', () => {
    const { water } = sceneWaterFromReads(reads(lakes, [0, 1, 2, 3]), BOX)
    const ocean = water[3]
    for (const [lng, lat] of ring(ocean)) {
      expect(lng).toBeGreaterThanOrEqual(BOX[0] - 1e-12)
      expect(lng).toBeLessThanOrEqual(BOX[2] + 1e-12)
      expect(lat).toBeGreaterThanOrEqual(BOX[1] - 1e-12)
      expect(lat).toBeLessThanOrEqual(BOX[3] + 1e-12)
    }
    const [lng, lat] = at(-2900, -2900)
    expect(pointInPolygon(ocean, lng, lat)).toBe(true)
    expect(pointInPolygon(ocean, ...at(0, 0))).toBe(false)
  })

  it('drops a ring wholly outside the box', () => {
    expect(clipRingToBox(square(9000, 9000, 100), BOX)).toBeNull()
  })

  it('rounds the box to its grid, so nearby scenes ask the same question, longitude first in CQL', () => {
    expect(sceneWaterBox([-122.5512, 53.8701, -122.4405, 53.9299])).toEqual([-122.56, 53.87, -122.44, 53.93])
    const url = new URL(sceneWaterUrl(SCENE_WATER_SOURCES[0], [-122.56, 53.87, -122.44, 53.93]))
    expect(url.searchParams.get('CQL_FILTER')).toBe("BBOX(GEOMETRY,-122.56,53.87,-122.44,53.93,'EPSG:4326')")
    expect(url.searchParams.has('bbox')).toBe(false)
  })

  it('packages the same view identically from two reads of the same box', () => {
    const package_ = (order: SceneWaterRead[]) =>
      buildScenePackage({
        eye: EYE,
        eyeHeightMeters: 1.5,
        bearingDegrees: 10,
        pitchDegrees: 0,
        verticalFovDegrees: 40,
        forest: {
          anchorLatitude: EYE.lat,
          stands: [],
          clearings: sceneWaterFromReads(order, BOX).water,
          openings: [],
          standHeightMeters: 25,
        },
        elevation: { elevationAt: (lng: number) => 600 + (lng - EYE.lng) * 1000 },
        water: sceneWaterFromReads(order, BOX).water,
        treeRadiusMeters: 300,
        terrainRadiusMeters: 1500,
        terrainSpacingMeters: 30,
        includeModels: false,
        createdAt: new Date('2026-11-30T00:00:00Z'),
      })
    const first = package_(reads(lakes, [0, 1, 2, 3]))
    const second = package_(reads([lakes[1], lakes[2], lakes[0]], [2, 3, 1, 0]))
    expect(JSON.stringify(second)).toBe(JSON.stringify(first))
    expect(first.water?.length).toBeGreaterThan(0)
  })
})

function ring(geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon): GeoJSON.Position[] {
  return geometry.type === 'Polygon' ? geometry.coordinates[0] : geometry.coordinates.flatMap((p) => p[0])
}
