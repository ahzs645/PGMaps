import { describe, expect, it } from 'vitest'

import { placeTrees } from './forest'
import { forestBands, forestPatches, harvestChangeBoxes, patchCacheFor, patchUnchangedBy } from './forestPatches'
import { createSampleScene, parseScene, serializeScene, type ForestryScene } from './scene'
import { buildSceneInput, sceneFingerprint } from './sceneInput'
import {
  atlasRoadClass,
  clearedWidthOf,
  lineStrips,
  mappedRoadsFromReply,
  mappedRoadsUrl,
  parseAddedRoads,
  roadClearings,
  roadSurfaces,
  sceneRoadBox,
  sceneRoadsNote,
  SCENE_ROAD_CLASSES,
  STRIP_RUN_METERS,
  tenureRoadsFromReply,
  tenureRoadsUrl,
  type LngLat,
  type SceneRoad,
} from './sceneRoads'
import { pointInPolygon, preparePolygons } from './visibility'

const CENTRE = { lng: -122.75, lat: 53.9 }
const EAST = 111_320 * Math.cos((CENTRE.lat * Math.PI) / 180)
const at = (east: number, north: number): LngLat => [CENTRE.lng + east / EAST, CENTRE.lat + north / 111_320]
const metres = (point: { lng: number; lat: number } | LngLat): [number, number] => {
  const [lng, lat] = Array.isArray(point) ? point : [point.lng, point.lat]
  return [(lng - CENTRE.lng) * EAST, (lat - CENTRE.lat) * 111_320]
}

/** Distance in metres from a point to a polyline, on the local plane. */
function offLine(point: [number, number], line: LngLat[]): number {
  let best = Infinity
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = metres(line[i - 1])
    const [bx, by] = metres(line[i])
    const dx = bx - ax,
      dy = by - ay
    const t = Math.max(0, Math.min(1, ((point[0] - ax) * dx + (point[1] - ay) * dy) / (dx * dx + dy * dy)))
    best = Math.min(best, Math.hypot(point[0] - ax - t * dx, point[1] - ay - t * dy))
  }
  return best
}

/** A road that runs east 1.2 km, turns hard north (a hairpin's worth of bend) and back west. */
const WINDING: LngLat[] = [
  at(-600, -100),
  at(-200, -110),
  at(200, -90),
  at(600, -100),
  at(640, -60),
  at(600, -20),
  at(200, 0),
  at(-300, 10),
]

const road = (overrides: Partial<SceneRoad> = {}): SceneRoad => ({
  id: 'road-1',
  name: 'Test FSR',
  roadClass: 'fsr',
  lines: [WINDING],
  source: 'drawn',
  ...overrides,
})

describe('road strips', () => {
  it('cover the right-of-way, and no more', () => {
    const strips = lineStrips(WINDING, 20)
    const prepared = preparePolygons(strips)
    // Along every leg, on the line and 9 m off it: inside. 11 m off: outside, unless that is near another leg.
    for (let i = 1; i < WINDING.length; i++) {
      const [ax, ay] = metres(WINDING[i - 1])
      const [bx, by] = metres(WINDING[i])
      const length = Math.hypot(bx - ax, by - ay)
      const [nx, ny] = [-(by - ay) / length, (bx - ax) / length]
      for (let t = 0.05; t < 1; t += 0.1) {
        const [x, y] = [ax + (bx - ax) * t, ay + (by - ay) * t]
        for (const off of [0, 9, -9]) {
          const lng = CENTRE.lng + (x + nx * off) / EAST
          const lat = CENTRE.lat + (y + ny * off) / 111_320
          expect(prepared.contains(lng, lat)).toBe(true)
        }
        for (const off of [11, -11]) {
          const p: [number, number] = [x + nx * off, y + ny * off]
          if (offLine(p, WINDING) < 10.5) continue
          expect(prepared.contains(CENTRE.lng + p[0] / EAST, CENTRE.lat + p[1] / 111_320)).toBe(false)
        }
      }
    }
  })

  it('leave no wedge where two runs meet, round the bend included', () => {
    const prepared = preparePolygons(lineStrips(WINDING, 20))
    // Every point within 9 m of a vertex where the road turns is cleared (its two ends are square).
    for (const vertex of WINDING.slice(1, -1)) {
      const [x, y] = metres(vertex)
      for (let a = 0; a < 360; a += 15) {
        const r = (a * Math.PI) / 180
        expect(
          prepared.contains(CENTRE.lng + (x + 9 * Math.cos(r)) / EAST, CENTRE.lat + (y + 9 * Math.sin(r)) / 111_320),
        ).toBe(true)
      }
    }
  })

  it('are cut into runs no longer than a run, so each has a small box', () => {
    const straight = [at(-2000, 0), at(-1000, 0), at(0, 0), at(1000, 0), at(2000, 0)]
    const dense: LngLat[] = []
    for (let x = -2000; x <= 2000; x += 50) dense.push(at(x, 0))
    for (const line of [straight, dense]) {
      const strips = lineStrips(line, 20).filter((strip) => strip.coordinates[0].length !== 13)
      expect(strips.length).toBeGreaterThan(1)
      for (const strip of strips) {
        const xs = strip.coordinates[0].map((point) => metres(point as LngLat)[0])
        // A run ends at the first vertex past the run's length.
        expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(Math.max(STRIP_RUN_METERS + 50, 1000) + 1)
      }
    }
  })

  it('take the class width unless the reviewer set one, and draw the surface inside it', () => {
    expect(clearedWidthOf(road())).toBe(SCENE_ROAD_CLASSES.fsr.clearedMeters)
    expect(clearedWidthOf(road({ clearedWidthMeters: 32 }))).toBe(32)
    const surface = preparePolygons(
      roadSurfaces([road({ paved: true })]).features.map((f) => f.geometry as GeoJSON.Polygon),
    )
    const mid = at(0, -100)
    expect(surface.contains(mid[0], mid[1])).toBe(true)
    const verge = at(0, -100 + SCENE_ROAD_CLASSES.fsr.surfaceMeters / 2 + 2)
    expect(surface.contains(verge[0], verge[1])).toBe(false)
    expect(roadSurfaces([road({ paved: true })]).features.every((f) => f.properties?.paved === 1)).toBe(true)
  })
})

describe('the drawn stand on a road', () => {
  const grow = (clearings: GeoJSON.Polygon[], extra: Partial<Parameters<typeof placeTrees>[0]> = {}) =>
    placeTrees({ stands: [], clearings, centre: CENTRE, radiusMeters: 900, spacingMeters: 6, ...extra })

  it('places no stem on a road clearing', () => {
    const clearings = roadClearings([road()]) as GeoJSON.Polygon[]
    const without = grow([])
    const withRoad = grow(clearings)
    const half = SCENE_ROAD_CLASSES.fsr.clearedMeters / 2
    expect(withRoad.length).toBeLessThan(without.length)
    for (const tree of withRoad) {
      expect(clearings.some((strip) => pointInPolygon(strip, tree.lng, tree.lat))).toBe(false)
      // A little under the half-width: the strips narrow slightly at a bend's inside vertex. The road's two ends are
      // square, so a stem past an end may stand nearer its last point.
      const [x, y] = metres(tree)
      const nearEnd = [WINDING[0], WINDING.at(-1)!].some(
        (end) => Math.hypot(x - metres(end)[0], y - metres(end)[1]) < half * 1.5,
      )
      if (!nearEnd) expect(offLine([x, y], WINDING)).toBeGreaterThan(half * 0.9)
    }
    // Every stem the road leaves standing is where it stood: a clearing takes stems away and moves none.
    const kept = new Set(withRoad.map((tree) => `${tree.lng},${tree.lat}`))
    const lost = without.filter((tree) => !kept.has(`${tree.lng},${tree.lat}`))
    expect(lost.length + withRoad.length).toBe(without.length)
    expect(lost.every((tree) => offLine(metres(tree), WINDING) <= half + 1)).toBe(true)
  })

  it('never roofs a highway with a far canopy tile', () => {
    const highway: LngLat[] = [at(-1200, 37), at(1200, 37)]
    const clearings = roadClearings([{ lines: [highway], roadClass: 'highway' }]) as GeoJSON.Polygon[]
    const trees = placeTrees({
      stands: [],
      clearings,
      centre: CENTRE,
      radiusMeters: 1200,
      spacingMeters: 80,
      canopyTileMeters: 100,
    })
    let shortened = 0
    for (const tree of trees) {
      const half = 50 * (tree.canopy?.reach ?? 0)
      if ((tree.canopy?.reach ?? 0) < 1) shortened += 1
      for (const [dx, dy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, 0],
      ]) {
        const lng = tree.lng + (dx * half) / EAST
        const lat = tree.lat + (dy * half) / 111_320
        expect(clearings.some((strip) => pointInPolygon(strip, lng, lat))).toBe(false)
      }
    }
    expect(shortened).toBeGreaterThan(4)
  })

  it('regrows only the patches round a road: a placement with roads is new, and its change boxes stay by the road', () => {
    const water: GeoJSON.Polygon = {
      type: 'Polygon',
      coordinates: [[at(2000, 2000), at(2100, 2000), at(2100, 2100), at(2000, 2100), at(2000, 2000)]],
    }
    const before = [water]
    const after = [water, ...(roadClearings([road()]) as GeoJSON.Polygon[])]
    const kept: Array<{ placement: readonly unknown[]; patches: Map<string, unknown> }> = []
    const first = patchCacheFor(kept, [CENTRE.lat, before])
    expect(patchCacheFor(kept, [CENTRE.lat, before])).toBe(first)
    // The road's clearings are a new placement, so the stand is placed again with them.
    expect(patchCacheFor(kept, [CENTRE.lat, after])).not.toBe(first)

    const changed = harvestChangeBoxes(
      { clearings: before, openings: [], thinnings: [] },
      { clearings: after, openings: [], thinnings: [] },
    )
    expect(changed.length).toBe(after.length - 1)
    const bands = forestBands(3500)
    const patches = forestPatches(CENTRE, bands, CENTRE.lat)
    const touched = patches.filter((patch) => !patchUnchangedBy(patch, bands[patch.band], changed))
    expect(touched.length).toBeGreaterThan(0)
    expect(touched.length).toBeLessThan(patches.length / 2)
  })
})

describe('roads on the scene', () => {
  const withRoads = (scene: ForestryScene): ForestryScene => ({
    ...scene,
    clearMappedRoads: true,
    addedRoads: [
      road(),
      road({ id: 'road-2', name: 'Spur', roadClass: 'spur', clearedWidthMeters: 12, source: 'tenure', sourceId: '42' }),
    ],
  })

  it('never change the run: out of the fingerprint and the analysis input', () => {
    const scene = createSampleScene()
    expect(sceneFingerprint(withRoads(scene))).toBe(sceneFingerprint(scene))
    expect(buildSceneInput(withRoads(scene))).toEqual(buildSceneInput(scene))
  })

  it('come back from a saved scene, and a scene saved before them opens as it did', () => {
    const scene = createSampleScene()
    const plain = parseScene(JSON.parse(serializeScene(scene)))!
    expect(plain.clearMappedRoads).toBeUndefined()
    expect(plain.addedRoads).toBeUndefined()
    const back = parseScene(JSON.parse(serializeScene(withRoads(scene))))!
    expect(back.clearMappedRoads).toBe(true)
    expect(back.addedRoads).toEqual(withRoads(scene).addedRoads)
  })

  it('drop a malformed road rather than the scene', () => {
    const roads = parseAddedRoads([
      road(),
      { id: 'no-line', lines: [[[0, 0]]] },
      { id: 'road-1', lines: [WINDING] },
      { id: 'odd', name: 7, roadClass: 'motorway', lines: [[at(0, 0), [NaN, 1], at(100, 0)]], clearedWidthMeters: 999 },
      null,
    ])
    expect(roads.map((entry) => entry.id)).toEqual(['road-1', 'odd'])
    expect(roads[1]).toMatchObject({ name: 'Added road', roadClass: 'fsr', clearedWidthMeters: 120, source: 'drawn' })
    expect(roads[1].lines[0]).toHaveLength(2)
    expect(parseAddedRoads('nonsense')).toEqual([])
  })
})

describe('reading mapped and tenure roads', () => {
  it('asks the atlas for the rounded box in CQL, longitude first, and never with a bbox parameter', () => {
    const box = sceneRoadBox([-122.755, 53.851, -122.501, 53.949])
    expect(box).toEqual([-122.76, 53.85, -122.5, 53.95])
    const url = new URL(mappedRoadsUrl(box))
    expect(url.searchParams.get('bbox')).toBeNull()
    expect(url.searchParams.get('CQL_FILTER')).toContain("BBOX(GEOMETRY,-122.76,53.85,-122.5,53.95,'EPSG:4326')")
    expect(url.searchParams.get('CQL_FILTER')).toContain("ROAD_SURFACE NOT IN ('overgrown','decommissioned')")
    expect(url.searchParams.get('propertyName')).toBe('DIGITAL_ROAD_ATLAS_LINE_ID,ROAD_CLASS,ROAD_SURFACE,GEOMETRY')
  })

  it('classes atlas lines, keeps each once in id order, and leaves out roads with nothing cleared', () => {
    expect(atlasRoadClass('highway', 'paved')).toBe('highway')
    expect(atlasRoadClass('resource', 'overgrown')).toBeNull()
    expect(atlasRoadClass('skid', 'rough')).toBeNull()
    const line = (id: number, roadClass: string, surface: string) => ({
      type: 'Feature',
      id: `DRA.${id}`,
      geometry: { type: 'LineString', coordinates: [at(0, 0), at(100, 0)] },
      properties: { DIGITAL_ROAD_ATLAS_LINE_ID: id, ROAD_CLASS: roadClass, ROAD_SURFACE: surface },
    })
    const { roads, truncated } = mappedRoadsFromReply({
      features: [
        line(30, 'resource', 'loose'),
        line(10, 'highway', 'paved'),
        line(30, 'resource', 'loose'),
        line(20, 'trail', 'loose'),
        line(25, 'unclassified', 'overgrown'),
      ],
      numberMatched: 5,
    })
    expect(roads.map((entry) => [entry.sourceId, entry.roadClass, !!entry.paved])).toEqual([
      ['10', 'highway', true],
      ['30', 'resource', false],
    ])
    expect(truncated).toBe(false)
    expect(mappedRoadsFromReply({ features: [line(1, 'local', 'paved')], numberMatched: 9 }).truncated).toBe(true)
    expect(() => mappedRoadsFromReply({ exceptions: [] })).toThrow()
  })

  it('lists tenure sections as candidates, Forest Service Roads first, asking for no client field', () => {
    const url = new URL(tenureRoadsUrl([-122.8, 53.8, -122.7, 53.9]))
    expect(url.searchParams.get('outFields')).not.toMatch(/CLIENT/)
    expect(url.searchParams.get('geometry')).toBe('-122.8,53.8,-122.7,53.9')
    const { roads } = tenureRoadsFromReply({
      features: [
        {
          type: 'Feature',
          id: 1,
          geometry: { type: 'LineString', coordinates: [at(0, 0), at(900, 0)] },
          properties: { OBJECTID: 1, FILE_TYPE_CODE: 'B01', FOREST_FILE_ID: 'R1234', LIFE_CYCLE_STATUS_CODE: 'ACTIVE' },
        },
        {
          type: 'Feature',
          id: 2,
          geometry: {
            type: 'MultiLineString',
            coordinates: [
              [at(0, 0), at(100, 0)],
              [at(200, 0), at(300, 0)],
            ],
          },
          properties: { OBJECTID: 2, FILE_TYPE_CODE: 'B40', FOREST_FILE_ID: '9195', ROAD_SECTION_ID: '01' },
        },
        { type: 'Feature', id: 3, geometry: null, properties: { OBJECTID: 3, FILE_TYPE_CODE: 'B40' } },
      ],
    })
    expect(roads.map((entry) => [entry.sourceId, entry.kind, entry.roadClass, entry.lines.length])).toEqual([
      ['2', 'fsr', 'fsr', 2],
      ['1', 'permit', 'resource', 1],
    ])
    expect(roads[0].name).toBe('9195 · 01 (FSR)')
  })

  it('names what the stand was kept off in a package note, and nothing when it was not', () => {
    expect(sceneRoadsNote(null, false, 0)).toBeNull()
    expect(sceneRoadsNote(null, true, 0)).toMatch(/not yet read/)
    expect(
      sceneRoadsNote(
        {
          status: 'ready',
          box: [-122.76, 53.85, -122.5, 53.95],
          roads: [],
          truncated: true,
          readAt: '2026-12-03T00:00:00Z',
        },
        true,
        2,
      ),
    ).toMatch(/0 Digital Road Atlas lines.*cut short.*2 roads the reviewer added/)
  })
})
