import { readFileSync } from 'node:fs'
import type { StyleSpecification } from 'maplibre-gl'
import { describe, expect, it } from 'vitest'
import { frameOnTerrain, heightNear, screenProjector, uphillView, type GroundPoint } from '@/lib/geo/terrainFraming'
import {
  areaHectares,
  boundarySigns,
  evenProfile,
  floodlightSpacing,
  hardestRating,
  hillItems,
  hillView,
  mostlyInside,
  panLimits,
  pointAlong,
  ringHectares,
  runFeatures,
  runMatches,
  screenDistance,
  stationFeatures,
  type SkiHill,
} from './skiHill'
import { SKI_MAPS as ENTRIES } from './hills'
import { reliefPlace, WINTER, winterStyle } from './winterStyle'

const read = (id: string) => JSON.parse(readFileSync(new URL(`./data/${id}.json`, import.meta.url), 'utf8')) as SkiHill
const HILLS = ENTRIES.map(({ id }) => read(id))

describe.each(HILLS.map((hill) => [hill.id, hill] as const))('%s', (id, hill) => {
  const drawnHeights = ENTRIES.find((entry) => entry.id === id)!.exaggeration
  const items = hillItems(hill, hill.id)

  it('gives every item its own id, and lifts only runs that exist', () => {
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length)
    const runs = new Set(hill.runs.map((run) => run.id))
    for (const lift of hill.lifts) for (const id of lift.runs) expect(runs.has(id)).toBe(true)
  })

  if (hill.nordic) {
    it('keeps cross-country climbs and avoids showing a downhill grooming width', () => {
      expect(hill.runs.some(({ parts: [{ line }] }) => line[0][2] < line[line.length - 1][2])).toBe(true)
      expect(runFeatures(hill).features.every((feature) => feature.properties?.width === 0)).toBe(true)
    })
  } else {
    it('draws runs downhill and lifts uphill', () => {
      for (const run of hill.runs)
        for (const part of run.parts) expect(part.line[0][2]).toBeGreaterThanOrEqual(part.line[part.line.length - 1][2])
      for (const lift of hill.lifts) expect(lift.topM).toBeGreaterThan(lift.bottomM)
    })
  }

  it.each([
    ['desktop', 1100, 800, { top: 30, right: 30, bottom: 30, left: 30 }],
    ['phone under a card', 390, 780, { top: 70, right: 60, bottom: 320, left: 20 }],
  ])('fits every run, lift, area and the boundary on screen: %s', (_name, width, height, insets) => {
    for (const exaggeration of [drawnHeights, 0])
      for (const item of items) {
        const seen = item.type === 'boundary' ? hillView(hill) : uphillView(item.points)
        const direction = { bearing: seen.bearing ?? 0, pitch: exaggeration ? seen.pitch : 0 }
        const view = { width, height, insets, exaggeration, minZoom: 10, maxZoom: 17 }
        const camera = frameOnTerrain(item.points, direction, view)!
        const project = screenProjector(camera, view, heightNear(item.points, ...camera.center) * exaggeration)
        for (const p of item.points.map(project)) {
          expect(p.x, item.id).toBeGreaterThanOrEqual(insets.left - 2)
          expect(p.x, item.id).toBeLessThanOrEqual(width - insets.right + 2)
          expect(p.y, item.id).toBeGreaterThanOrEqual(insets.top - 2)
          expect(p.y, item.id).toBeLessThanOrEqual(height - insets.bottom + 2)
        }
      }
  })

  it('keeps the pan limits clear of every view the camera frames', () => {
    const [[west, south], [east, north]] = panLimits(hill)
    const screen = { width: 390, height: 780, insets: { top: 72, right: 64, bottom: 350, left: 24 } }
    for (const item of items) {
      const seen = item.type === 'boundary' ? hillView(hill) : uphillView(item.points)
      const { center, zoom } = frameOnTerrain(
        item.points,
        { bearing: seen.bearing ?? 0, pitch: seen.pitch },
        { ...screen, exaggeration: drawnHeights, minZoom: 10, maxZoom: 17 },
      )!
      // As MapLibre checks it: the screen laid flat, north up.
      const perPixel = 360 / (512 * 2 ** zoom)
      const up = (screen.height / 2) * perPixel * Math.cos((center[1] * Math.PI) / 180)
      const across = (screen.width / 2) * perPixel
      expect(center[0] - across, item.id).toBeGreaterThan(west)
      expect(center[0] + across, item.id).toBeLessThan(east)
      expect(center[1] - up, item.id).toBeGreaterThan(south)
      expect(center[1] + up, item.id).toBeLessThan(north)
    }
  })
})

it('frames all of Troll without posting patrol signs or promising a descent from Black', () => {
  const hill = read('troll')
  expect(hill.approximateExtent).toBe(true)
  expect(boundarySigns(hill).features).toEqual([])
  expect(hill.lifts.map((lift) => lift.name).sort()).toEqual(['Black', 'Red', 'Silver Lift', 'Yellow'])
  expect(hill.lifts.find((lift) => lift.name === 'Black')?.runs).toEqual([])
  const items = hillItems(hill, 'Troll')
  expect(items.find((item) => item.type === 'run' && item.run.park)?.title).toBe('Terrain Park')
  for (const item of items) {
    if (item.type === 'run' || item.type === 'lift')
      expect(
        item.points.every((point) => mostlyInside([point], hill.boundary)),
        item.id,
      ).toBe(true)
  }
})

describe('reading a run', () => {
  const revelstoke = HILLS[0]
  const run = (id: string) => revelstoke.runs.find((r) => r.id === id)!

  it('is as hard as its hardest part, and matches a filter on any part', () => {
    expect(run('snow-rodeo').parts.map((p) => p.rating)).toEqual(['intermediate', 'advanced'])
    expect(hardestRating(run('snow-rodeo'))).toBe('advanced')
    expect(runMatches(run('snow-rodeo'), new Set(['intermediate']))).toBe(true)
    expect(runMatches(run('snow-rodeo'), new Set(['easy']))).toBe(false)
    expect(runMatches(run('snow-rodeo'), new Set())).toBe(true)
  })

  it('samples a profile at equal steps from end to end', () => {
    const { samples, distance } = evenProfile(
      [
        [0, 0, 100],
        [0, 0.001, 50],
        [0, 0.003, 0],
      ],
      3,
    )
    expect(distance).toBeCloseTo(333.6, 0)
    expect(samples).toEqual([100, 50, 25, 0])
  })

  it('finds a place along a line', () => {
    const line: Parameters<typeof pointAlong>[0] = [
      [0, 0, 0],
      [0, 0.001, 0],
      [0, 0.003, 0],
    ]
    expect(pointAlong(line, 0)).toEqual([0, 0])
    expect(pointAlong(line, 0.5)[1]).toBeCloseTo(0.0015, 8)
    expect(pointAlong(line, 1)).toEqual([0, 0.003])
  })

  it('tells a run beyond the boundary from one inside it', () => {
    expect(mostlyInside(run('snow-rodeo').parts[0].line, revelstoke.boundary)).toBe(true)
    const beyond = run('snow-rodeo').parts[0].line.map(([x, y, z]): GroundPoint => [x + 0.2, y, z])
    expect(mostlyInside(beyond, revelstoke.boundary)).toBe(false)
  })

  it('leaves out unnamed lines past the boundary', () => {
    const past = revelstoke.runs.filter(
      (r) => !r.name && r.parts.every((part) => !mostlyInside(part.line, revelstoke.boundary)),
    )
    expect(past).toEqual([])
  })

  it('keeps every glade, and the runs the trail map marks slow', () => {
    const glades = revelstoke.areas.filter((area) => area.kind === 'glade').map((area) => area.name)
    for (const name of ['Critical Path Glades', 'Conifers of Gnarnia Glades', 'Tasty Glades', 'Back 40 Glades'])
      expect(glades).toContain(name)
    for (const area of revelstoke.areas) {
      expect(areaHectares(area)).toBeGreaterThan(0)
      for (const ring of area.polygons.flat()) expect(ring[0]).toEqual(ring[ring.length - 1])
    }
    expect(revelstoke.runs.filter((r) => r.slow)).toHaveLength(5)
  })

  it('gives every run on the map a label, and says which are only numbers', () => {
    const hart = HILLS[1]
    const titles = new Map(hillItems(hart, 'Hart Ski Hill').map((item) => [item.id, item.title]))
    const drawn = runFeatures(hart, null, titles).features.map((feature) => feature.properties!)
    expect(drawn.every((run) => run.label)).toBe(true)
    expect(drawn.filter((run) => run.named).map((run) => run.label)).toEqual(['Terrain Park'])
  })

  it('boards a lift at the bottom and leaves it at the top', () => {
    const [on, off] = stationFeatures(HILLS[0]).features
    const { line } = HILLS[0].lifts[0]
    expect([on.properties!.boards, off.properties!.boards]).toEqual([true, false])
    expect(on.geometry.coordinates).toEqual(line[0].slice(0, 2))
    expect(off.geometry.coordinates).toEqual(line[line.length - 1].slice(0, 2))
  })

  it('measures a boundary in hectares', () => {
    const square: Parameters<typeof ringHectares>[0] = [
      [0, 0, 0],
      [0, 0.01, 0],
      [0.01, 0.01, 0],
      [0.01, 0, 0],
      [0, 0, 0],
    ]
    expect(ringHectares(square)).toBeCloseTo(123.6, 0)
  })

  it('measures a click from the nearest part of a line, not its corners', () => {
    expect(
      screenDistance({ x: 50, y: 4 }, [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ]),
    ).toBe(4)
  })
})

describe('winterStyle', () => {
  const base: StyleSpecification = {
    version: 8,
    sources: { tiles: { type: 'vector', url: 'x' } },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#fafaf8' } },
      { id: 'landcover', type: 'fill', source: 'tiles', 'source-layer': 'landuse' },
      { id: 'park_national_park', type: 'fill', source: 'tiles', 'source-layer': 'landuse' },
      { id: 'water', type: 'fill', source: 'tiles', 'source-layer': 'water' },
      { id: 'road_path', type: 'line', source: 'tiles', 'source-layer': 'roads' },
      { id: 'road_minor_fill', type: 'line', source: 'tiles', 'source-layer': 'roads' },
    ],
  }

  it('whitens the ground, colours the water and leaves out the basemap’s own paths', () => {
    const { layers } = winterStyle(base)
    expect(layers.map((layer) => layer.id)).toEqual(['background', 'landcover', 'water', 'road_minor_fill'])
    expect(layers[0].paint).toMatchObject({ 'background-color': WINTER.snow })
    expect(layers[2].paint).toMatchObject({ 'fill-color': WINTER.water })
    expect(base.layers[0].paint).toEqual({ 'background-color': '#fafaf8' })
  })

  it('puts the relief just above the ground', () => {
    expect(reliefPlace(winterStyle(base).layers.map((layer) => layer.id))).toBe('water')
    expect(reliefPlace(['background'])).toBeUndefined()
  })
})

it('measures how far apart a hill’s lamp posts stand', () => {
  const at = (...places: [number, number][]) =>
    ({ floodlights: { date: '2026-05-05', credit: '', posts: places.map((place) => ({ at: place })) } }) as SkiHill
  expect(floodlightSpacing(at([0, 0], [1, 0], [3, 0], [6, 0]))).toBeCloseTo(2)
  // At 60° north a degree of latitude is drawn twice as long as one of longitude.
  expect(floodlightSpacing(at([0, 60], [0, 61]))).toBeCloseTo(2)
  expect(floodlightSpacing(at([0, 0]))).toBe(0)
  expect(floodlightSpacing({} as SkiHill)).toBe(0)
})
