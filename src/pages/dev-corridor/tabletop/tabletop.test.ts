import '../surveyFixtures'
import { study } from '../transmission'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Box3, Mesh } from 'three'
import { testRegistry, settledValue } from '@/lib/state/testing'
import { mapAtom, subjectAtom } from './state/web'
import { comparisons } from './comparisons'
import {
  checkedMap,
  frame,
  nearby,
  photoId,
  photos,
  readDisplay,
  sceneDate,
  visibleFocus,
  viewpoints,
  type SiteMap,
} from './landmarks'
import { checkedGrid, displayGrid, extent, mines, modelId, sampleAt, transect, type Mine, type Grid } from './catalogue'
import { baseM, makePlate, releasePlate } from './model'
import { corridorFile, corridorJson } from '@/pages/dev-corridor/testing/corridorFile'

const load = (id: Mine): Grid => corridorJson('tabletop/grids/' + id + '.json')
const loadMap = (id: Mine): SiteMap => corridorJson('tabletop/grids/map-' + id + '.json')
const demo: Grid = {
  ...load('gibraltar'),
  rows: 3,
  columns: 3,
  step: 10,
  dm: [100, 200, 300, 300, 500, 700, 800, 900, 1000],
}

describe('Tabletop measurement', () => {
  it('reads either side of the model triangle and the last row and column', () => {
    expect(sampleAt(demo, [0.25, 0.25])).toBe(17.5)
    expect(sampleAt(demo, [0.75, 0.75])).toBe(37.5)
    expect(sampleAt(demo, [2, 2])).toBe(100)
    expect(sampleAt(demo, [2.1, 1])).toBeNull()
  })
  it('does not connect a section across a display-only patch', () => {
    const grid = checkedGrid('gibraltar', { ...demo, dm: demo.dm.with(4, null) })
    expect(displayGrid(grid)[4]).toBeCloseTo(52.5)
    expect(sampleAt(grid, [1, 1])).toBeNull()
    expect(sampleAt(grid, [0, 1])).toBe(30)
    const line = transect(grid, [
      [0, 1],
      [2, 1],
    ])!
    expect(line.points.map((p) => p.y)).toEqual([30, null, 70])
    expect(line.rise).toBeNull()
    expect(line.grade).toBeNull()
    expect(line.ascent).toBeNull()
    expect(line.descent).toBeNull()
    expect(grid.slopes.every(Number.isNaN)).toBe(true)
  })
  it('computes slope angles on the original grid and tracks both directions across a ridge', () => {
    const plane = checkedGrid('gibraltar', { ...demo, dm: [100, 200, 300, 100, 200, 300, 100, 200, 300] })
    expect(plane.slopes[4]).toBeCloseTo(45)
    expect(plane.slopes.filter(Number.isFinite)).toHaveLength(1)
    expect(checkedGrid('gibraltar', { ...demo, dm: demo.dm.with(0, null) }).slopes[4]).toBeNaN()
    const ridge = { ...demo, dm: demo.dm.with(1, 500) }
    expect(
      transect(ridge, [
        [0, 0],
        [2, 0],
      ]),
    ).toMatchObject({ ascent: 40, descent: 20, rise: 20 })
  })
  it('computes signed grade in horizontal grid metres before the height transformation', () => {
    const line = transect(demo, [
      [2, 2],
      [0, 2],
    ])!
    expect(line).toMatchObject({ length: 20, rise: -20, grade: -100 })
    expect(
      transect(demo, [
        [1, 1],
        [1, 1],
      ]),
    ).toBeNull()
    expect(transect(demo, [[0, 0]])).toBeNull()
  })
  it('rejects mismatched models, unsupported grids and impossible heights', () => {
    expect(modelId('constructor')).toBe('gibraltar')
    expect(modelId('downtown')).toBe('downtown')
    expect(() => checkedGrid('highland', demo)).toThrow()
    expect(() => checkedGrid('gibraltar', { ...demo, columns: 8 })).toThrow()
    expect(() => checkedGrid('gibraltar', { ...demo, dm: Array(9).fill(null) })).toThrow()
    expect(() => checkedGrid('gibraltar', { ...demo, dm: demo.dm.with(5, Infinity) })).toThrow()
  })
})

describe('Independent mine comparisons', () => {
  it.each(Object.keys(mines) as Mine[])('%s has three mapped stops on known elevations and two dated images', (id) => {
    const grid = checkedGrid(id, load(id)),
      map = checkedMap(grid, loadMap(id))
    const stops = viewpoints(grid, map)
    expect(stops).toHaveLength(5)
    expect(sampleAt(grid, stops[0].at)).toBe(grid.low)
    expect(sampleAt(grid, stops[1].at)).toBe(grid.high)
    for (const stop of stops.slice(2)) {
      const short = readDisplay(id, new URLSearchParams({ focus: stop.key }))
      expect(visibleFocus(short, stop).layers).toEqual([stop.way!.layer])
      expect(short.layers).toEqual([])
      expect(sampleAt(grid, stop.at)).not.toBeNull()
      expect(nearby(stop.at, map, [stop.way!.layer])).toBeTruthy()
      expect(nearby(stop.at, map, [])).toBeUndefined()
    }
    expect(photos(id)).toEqual([photoId(id, 'earlier'), photoId(id, 'later')])
    expect(sceneDate(photos(id)[0])).toMatch(/^2019-0[78]-/)
    expect(sceneDate(photos(id)[1])).toMatch(/^202[45]-08-/)
    for (const scene of photos(id)) {
      const data = readFileSync(corridorFile('tabletop/grids/photo-' + scene + '.jpg'))
      expect(data.readUInt16BE(0)).toBe(0xffd8)
    }
  })
  it('keeps the display surface and camera stop local to the relevant site', () => {
    const params = new URLSearchParams('surface=later&focus=1117936076&layers=belt,none,belt')
    expect(readDisplay('gibraltar', params)).toEqual({ surface: 'later', focus: '1117936076', layers: ['belt'] })
    expect(readDisplay('willow', params).focus).toBe('')
    expect(readDisplay('tower', params)).toEqual({ surface: 'elevation', focus: '', layers: [] })
    expect(readDisplay('willow', new URLSearchParams('surface=constructor&focus=__proto__')).surface).toBe('elevation')
  })
  it('fetches a matching OSM overlay separately and rejects a shifted UTM origin', async () => {
    const grid = checkedGrid('gibraltar', load('gibraltar'))
    const data = loadMap('gibraltar')
    const registry = testRegistry({
      dataFiles: {
        json: async <T>(path: string) => {
          expect(path).toContain('map-gibraltar.json')
          return data as T
        },
      },
    })
    try {
      expect((await settledValue(registry, mapAtom(frame(grid))))?.features).toHaveLength(42)
      expect(() => checkedMap(grid, { ...data, west: data.west + grid.step })).toThrow()
    } finally {
      registry.dispose()
    }
  })
  it('leaves exported terrain untouched when a viewer changes surfaces', () => {
    const grid = checkedGrid('gibraltar', demo)
    const plate = makePlate({ kind: 'mine', id: 'gibraltar', grid }, 1.5)
    const original = plate.root.getObjectByName('Terrain') as Mesh
    const baseline = original.geometry.attributes.color
    const surface = original.clone()
    const layer = comparisons(grid, surface)
    try {
      layer.show({ surface: 'slope', layers: [], focus: '' }, null, null)
      expect(surface.geometry.attributes.color.array).not.toEqual(baseline.array)
      expect(original.geometry.attributes.color).toBe(baseline)
      expect(original.children).toHaveLength(0)
      layer.show({ surface: 'elevation', layers: [], focus: '' }, null, null)
      expect(surface.geometry.attributes.color.array).toEqual(baseline.array)
    } finally {
      layer.dispose()
      releasePlate(plate)
    }
  })
})

describe('Open terrain plates', () => {
  it.each(Object.keys(mines) as Mine[])(
    '%s has a dated or explicitly undated source and a level base at physical size',
    (id) => {
      const grid = checkedGrid(id, load(id))
      expect(grid.supported / grid.total).toBeGreaterThan(0.95)
      expect(grid.survey).toBe({ gibraltar: 2024, highland: null, fording: 2016, willow: 2025, milligan: 2025 }[id])
      expect(grid.tiles.every((name) => name.endsWith('.tif'))).toBe(true)
      const plate = makePlate({ id, kind: 'mine', grid }, 1.5)
      const { scale } = mines[id]
      const bounds = new Box3().setFromObject(plate.root)
      expect(bounds.min.y).toBeCloseTo(0, 6)
      expect(plate.dimensions.x).toBeCloseTo(extent(grid).east / scale, 5)
      expect(plate.dimensions.z).toBeCloseTo(extent(grid).south / scale, 5)
      expect(plate.dimensions.y).toBeCloseTo(((grid.high - grid.low) * 1.5) / scale + baseM, 5)
      const surface = plate.root.getObjectByName('Terrain') as Mesh
      expect(surface.geometry.index?.count).toBe(6 * (grid.rows - 1) * (grid.columns - 1))
      expect(surface.geometry.attributes.normal.getY(0)).toBeGreaterThan(0)
      releasePlate(plate)
    },
  )
  it('requests only the selected plate through the data file service', async () => {
    const requested: string[] = []
    const registry = testRegistry({
      dataFiles: {
        json: async <T>(path: string) => {
          requested.push(path)
          return load('willow') as T
        },
      },
    })
    try {
      const s = await settledValue(registry, subjectAtom('willow'))
      expect(s.kind).toBe('mine')
      expect(requested).toHaveLength(1)
      expect(requested[0]).toContain('willow.json')
    } finally {
      registry.dispose()
    }
  })
  it.each(['tower', 'span'] as const)('uses the Prince George scan and real assembly for %s', async (id) => {
    const registry = testRegistry()
    try {
      const item = await settledValue(registry, subjectAtom(id))
      if (item.kind !== 'power') throw new Error('Expected transmission assembly')
      expect(item.height).toBeCloseTo(33.28)
      expect(item.sag).toBe(study.spans[1].bands[1].sag)
      expect(Boolean(item.plan.span)).toBe(id === 'span')
      const plate = makePlate(item, 1)
      expect(plate.root.userData.credit).toContain('OpenStreetMap')
      expect(new Box3().setFromObject(plate.root).min.y).toBeCloseTo(0, 5)
      if (id === 'span') {
        expect(plate.root.children.filter((p) => p.userData.role === 'conductor')).toHaveLength(3)
        const section = plate.root.getObjectByName('Ground section')!
        expect(section.userData.elevationsM).toHaveLength(49)
        expect(new Box3().setFromObject(section).min.y).toBeCloseTo(0, 5)
      } else expect(plate.root.getObjectByName('Ground section')).toBeUndefined()
      releasePlate(plate)
    } finally {
      registry.dispose()
    }
  })
})
