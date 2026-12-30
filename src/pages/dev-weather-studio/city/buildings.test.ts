import { afterEach, expect, it, vi } from 'vitest'
import { Raycaster, Vector3 } from 'three'
import { cityBlocks, cityBuildings } from './buildings'
import { citySway } from './quake'
import { DEFAULT_SCENARIO } from './scenario'
import { surfaceKey } from './surface'
import { CITY_N, type CityPoint, type CitySite } from './types'

const square = (r: number): CityPoint[] => [
  [-r, -r],
  [r, -r],
  [r, r],
  [-r, r],
  [-r, -r],
]
const site: CitySite = {
  location: { lat: 54, lng: -122, name: 'Test site' },
  terrain: { elevation: new Float32Array((CITY_N + 1) ** 2).fill(615), resolution: 24, credit: '' },
  features: {
    buildings: [
      { rings: [square(21.700001), square(10)], estimated: false, height: 12 },
      { rings: [square(6.700001)], baseHeight: 16, height: 85, estimated: true },
    ],
    roads: [],
    parks: [],
    water: [],
    credit: '',
  },
}
const scenario = { ...DEFAULT_SCENARIO, mode: 'quake' as const }
const frame = { scenario, simulation: { mode: 'quake' as const }, time: 7, night: false, showField: true, probe: null }
afterEach(() => {
  vi.unstubAllGlobals()
})

it('uses the same model scale for terrain and raised buildings and keeps all vertices finite', () => {
  const blocks = cityBlocks(site, 615)
  expect(blocks.blocks.map((b) => b.part)).toEqual([0, 1])
  expect(blocks.sway.length).toBe(blocks.positions.length / 3)
  expect(blocks.coords.length).toBe(blocks.sway.length * 2)
  expect(blocks.positions.every(Number.isFinite)).toBe(true)
  const start = blocks.blocks[1].start
  const heights = Array.from(blocks.positions.slice(start * 3)).filter((_, i) => i % 3 === 1)
  expect(Math.min(...heights)).toBe(16)
  expect(Math.max(...heights)).toBe(85)
})

it('keeps the hit wall in its source part and follows the roof during sway', () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ fillRect: () => {} }) }) })
  const view = cityBuildings(site, 615)
  try {
    const fromSide = new Raycaster(new Vector3(50, 9, 0), new Vector3(-1, 0, 0))
    const hit = fromSide.intersectObject(view.mesh)[0]
    expect(view.partAt(hit)).toBe(0)
    expect(view.footprint(hit).x).toBeCloseTo(21.7, 4)
    const topDown = (x: number) =>
      new Raycaster(new Vector3(x, 100, 0), new Vector3(0, -1, 0)).intersectObject(view.mesh)
    expect(topDown(9)).toHaveLength(0) // Empty courtyard.
    expect(view.partAt(topDown(0)[0])).toBe(1)
    expect(view.onRoof(0, 0, 1)?.toArray()).toEqual([0, 85, 0])
    view.update(frame)
    const d = citySway(0, 0, 85, scenario.bearing, scenario.strength, frame.time)
    const p = view.onRoof(0, 0, 1)!
    expect(p.x).toBeCloseTo(d * Math.cos(Math.PI / 3), 4)
    expect(p.z).toBeCloseTo(d * Math.sin(Math.PI / 3), 4)
    const touched = new Raycaster(p.clone().add(new Vector3(0, 10, 0)), new Vector3(0, -1, 0)).intersectObject(
      view.mesh,
    )[0]
    expect(view.footprint(touched).length()).toBeCloseTo(85, 5)
    view.update({ ...frame, scenario: DEFAULT_SCENARIO })
    expect(view.onRoof(0, 0, 1)?.x).toBe(0)
  } finally {
    view.dispose()
  }
})

it('advances arrival colours with the crest up to the last diagonal cells', () => {
  const key = (time: number) => surfaceKey({ ...frame, time })
  expect(key(2.01)).not.toBe(key(2.09))
  expect(key(3.5)).not.toBe(key(3.55))
  expect(key(3.6)).toBe(key(8))
})
