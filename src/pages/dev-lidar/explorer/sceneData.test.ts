import { readFileSync, readdirSync } from 'node:fs'
import { gunzipSync, gzipSync } from 'node:zlib'
import { describe, it, expect } from 'vitest'
import type { InventoryData } from '../inventory/types'
import { decodePointColumns } from '../inventory/pointCodec'
import { availableAttributes, channelFor, pointColors, valueText } from './attributes'
import { gridCoordinate, inventoryCloud, type Cloud } from './cloud'
import {
  gridGeometry,
  metricDistance,
  NO_FILTERS,
  pointGeometry,
  selectedGrid,
  sampleHull,
  selectRows,
  surfaceValues,
} from './sceneData'
import { HOME, readView, tileStyle, viewHash } from './viewState'
import { surveyDirectory, verifiedBytes } from './surveyFile'

const inventory: InventoryData = JSON.parse(
  readFileSync(new URL('../inventory/inventory.generated.json', import.meta.url), 'utf8'),
)
const directory = new URL('../inventory/points/', import.meta.url)
function original(id: string) {
  const bytes = gunzipSync(readFileSync(new URL(id + '.grid', directory)))
  return decodePointColumns(new Uint8Array(bytes).buffer)
}
const tiny: Cloud = {
  id: 'test',
  label: 'Synthetic',
  size: 4,
  origin: [201234, 5000999],
  crs: 3157,
  source: 'test',
  sourceCount: 5,
  ids: new Uint32Array([102, 101, 98, 55, 33]),
  positions: new Float32Array([0, 0, -0.1, 0, 0, 0.1, 0.2, 0.2, 1.2, 1, 0, 1.2, 2.1, 2.1, 2.1]),
  heightRange: [-0.1, 2.1],
  elevation: new Float64Array([9.9, 10.1, 11.2, 21.2, 32.1]),
  models: [
    {
      id: 'first',
      label: 'First',
      instance: new Int32Array([-1, 0, 0, 3, 5]),
      semantic: new Uint8Array([0, 1, 1, 1, 2]),
      classes: ['Ground', 'Low', 'High'],
    },
    { id: 'other', label: 'Other', instance: new Int32Array([-1, 1, 2, -1, 3]) },
  ],
}
const first = tiny.models[0]
const heights = channelFor(tiny, first, 'height')
const all = selectRows(tiny, heights, first, NO_FILTERS)

describe('PGMaps inventory adapter', () => {
  it('retains real zero IDs, signed residuals, original source rows and complete core totals', () => {
    let count = 0,
      below = 0
    const files = readdirSync(directory).filter((name) => name.endsWith('.grid'))
    expect(files).toHaveLength(7)
    for (const file of files) {
      const id = file.slice(0, -5),
        core = original(id),
        cloud = inventoryCloud(core, inventory, id)
      const model = cloud.models[0],
        n = cloud.ids.length
      count += n
      const input = new Uint32Array(n)
      for (let i = 0; i < n; i++) input[i] = i
      const voxels = selectedGrid(cloud, input, 1, 3)
      below += voxels.negative
      expect(voxels.counts.reduce((a, b) => a + b, 0) + voxels.negative).toBe(n)
      expect(Array.from(cloud.ids)).toEqual(core.points.map((r) => r[4]))
      if (id === '1-19') {
        expect(model.instance.filter((x) => x === 0)).toHaveLength(5)
        expect(model.instance.filter((x) => x < 0)).toHaveLength(36782)
        expect(voxels.negative).toBe(1024)
        expect(cloud.heightRange).toEqual([-0.47, 31.36])
        expect(availableAttributes(cloud, model)).not.toContain('rgb')
      }
      if (id === '7-25') {
        const row = cloud.ids.indexOf(5343285)
        expect(cloud.models.slice(0, 2).map((m) => m.instance[row])).toEqual([71, 41])
        const other = cloud.ids.indexOf(67916227)
        expect(cloud.models.slice(0, 2).map((m) => m.instance[other])).toEqual([186, -1])
      }
    }
    expect(count).toBe(607489)
    expect(below).toBe(12688)
  }, 60000)
  it('rejects stale or wrongly joined products and duplicate ids', () => {
    const id = '0-28',
      core = original(id)
    expect(() => inventoryCloud(core, { ...inventory, run_id: 'incorrect' }, id)).toThrow(/mismatch/)
    expect(() => inventoryCloud({ ...core, points: core.points.slice(1) }, inventory, id)).toThrow(/mismatch/)
    core.points[1][4] = core.points[0][4]
    expect(() => inventoryCloud(core, inventory, id)).toThrow(/duplicate/)
  })
})

describe('One selection drives all visualizations', () => {
  it('preserves inclusive floating limits, unknowns, hidden categories and valid segment 0', () => {
    expect([...selectRows(tiny, heights, first, { ...NO_FILTERS, height: [0.1, 1.2] }).rows]).toEqual([1, 2, 3])
    expect([...selectRows(tiny, heights, first, { ...NO_FILTERS, field: [1.2, 1.2] }).rows]).toEqual([2, 3])
    expect([...selectRows(tiny, heights, first, { ...NO_FILTERS, segment: 0 }).rows]).toEqual([1, 2])
    const semantic = channelFor(tiny, first, 'semantic')
    expect([...selectRows(tiny, semantic, first, { ...NO_FILTERS, assigned: true, hidden: [1] }).rows]).toEqual([4])
    const a = channelFor(tiny, first, 'agreement')
    expect(valueText(a, 1, tiny)).toBe('Both')
    expect(valueText(a, 3, tiny)).toBe('First only')
    expect(valueText(a, 0, tiny)).toBe('Neither')
    const missing = channelFor(tiny, { ...first, score: new Float32Array([NaN, 0, 1, NaN, 0.4]) }, 'score')
    expect([...selectRows(tiny, missing, first, { ...NO_FILTERS, field: [0, 1] }).rows]).toEqual([1, 2, 4])
  })
  it('intersects a local boundary, section and heights without altering the source or ids', () => {
    const mask = Uint8Array.of(1, 0, 1, 1, 1)
    const result = selectRows(
      tiny,
      heights,
      first,
      { ...NO_FILTERS, section: { axis: 'y', center: 0, width: 0.5 }, height: [0, 2] },
      mask,
    )
    expect([...result.rows]).toEqual([2, 3])
    expect(result.rows.map((i) => tiny.ids[i])).toEqual(Uint32Array.of(98, 55))
    expect(() => selectRows(tiny, heights, first, NO_FILTERS, mask.slice(1))).toThrow(/Boundary/)
    expect([...tiny.ids]).toEqual([102, 101, 98, 55, 33])
  })
  it('does not subsample analysis when the drawing budget changes', () => {
    const colour = pointColors(tiny, heights, 'Inferno', false, heights.domain)
    expect([...pointGeometry(tiny, colour, all, false, 2).indices]).toEqual([0, 2])
    const voxels = selectedGrid(tiny, all.rows, 1, 3)
    const cells = selectedGrid(tiny, all.rows, 1, 2)
    expect([...cells.counts]).toEqual([3, 1, 1])
    expect([...voxels.assignments]).toEqual([-1, 0, 1, 2, 3])
    expect(voxels.negative).toBe(1)
    const terrain = surfaceValues(cells, 'terrain', tiny, all.rows)
    for (const [i, n] of [10, 20, 30].entries()) expect(terrain[i]).toBeCloseTo(n, 5)
    expect([...surfaceValues(cells, 'elevation', tiny, all.rows)]).toEqual([11.2, 21.2, 32.1])
    const flat = gridGeometry(cells, cells.counts, {
      field: 'count',
      voxels: false,
      flat: false,
      ramp: 'Forest',
      size: 1,
      minimum: 2,
      reverse: false,
    })
    expect([...flat.indices]).toEqual([0])
    expect(flat.columnHeights![0]).toBeCloseTo(0.05)
    expect(metricDistance([0, 0, 8], [3, 4, -4])).toEqual({ horizontal: 5, vertical: -12, distance: 13 })
  })
  it('keeps signed half-metre and integer bins when preparing floats for the GPU', () => {
    for (const edge of [-10, -1, -0.5, 0, 0.5, 1, 3, 40.5, 79, 100, 100000]) {
      for (const value of [edge - 1e-8, edge, edge + 1e-8]) {
        const gpu = gridCoordinate(value)
        expect(Math.fround(gpu)).toBe(gpu)
        expect(Math.floor(gpu * 2)).toBe(Math.floor(value * 2))
        expect(Math.floor(gpu)).toBe(Math.floor(value))
      }
    }
  })
  it('keeps the selected return inside the draw budget without bypassing a filter', () => {
    const colours = pointColors(tiny, heights, 'Forest', false, heights.domain)
    const pinned = pointGeometry(tiny, colours, all, false, 2, 4)
    expect([...pinned.indices]).toEqual([0, 4])
    expect(pinned.positions.slice(-3)).toEqual(tiny.positions.slice(-3))
    expect(pinned.colors.slice(-3)).toEqual(colours.slice(-3))
    const filtered = selectRows(tiny, heights, first, { ...NO_FILTERS, segment: 0 })
    expect([...pointGeometry(tiny, colours, filtered, false, 1, 4).indices]).toEqual([1])
    expect(pointGeometry(tiny, colours, filtered, false, 1, 2).indices[0]).toBe(2)
    expect(sampleHull(tiny)).toHaveLength(3)
  })
  it('round trips full precision GPS, source overlays and visible categories', () => {
    const cloud = {
      ...tiny,
      gpsTime: Float64Array.of(401234567.001, 401234567.125, 401234567.75, 401234568.25, 401234569.005),
    }
    const gps = readView(cloud, '#color=gps&mask=401234567.125,401234568.25&hull=1&snow=1&sheet=dtm&noPoints=1')
    expect(gps.state.sheet).toBeNull()
    expect(gps.state.hidePoints).toBe(false)
    expect(gps.state.filters.field).toEqual([401234567.125, 401234568.25])
    expect(readView(cloud, viewHash(cloud, gps.state, HOME, null))).toEqual(gps)
    const category = readView(cloud, '#color=semantic&hidden=0,1,42,1&mask=0,1&scale=0,1')
    expect(category.state.filters.hidden).toEqual([0, 1])
    expect(category.state.filters.field).toBeNull()
    expect(category.state.scale).toBeNull()
    expect(readView(cloud, '#color=gps&mask=Infinity,1').state.filters.field).toBeNull()
  })
  it('follows the mapped model when inspecting tiles and uses both for assignment overlap', () => {
    expect(tileStyle({ metric: 'n_trees', attribute: 'instance', model: 'fm', compare: 'sat' })).toEqual({
      attribute: 'instance',
      model: 'sat',
    })
    expect(tileStyle({ metric: 'n_trees', attribute: 'score', model: 'fm', compare: 'sat' })).toEqual({
      attribute: 'instance',
      model: 'sat',
    })
    expect(tileStyle({ metric: 'n_trees', attribute: 'height', model: 'sat', compare: 'delta' })).toEqual({
      attribute: 'agreement',
      model: 'sat',
    })
    expect(tileStyle({ metric: 'zq90', attribute: 'height', model: 'fm', compare: 'sat' })).toEqual({
      attribute: 'height',
      model: 'fm',
    })
  })
  it('restores a view by source id and keeps plot coordinates and data out of links', () => {
    const { state } = readView(tiny, '#model=first&color=semantic&segment=0&return=98&edl=1&axis=y&width=1&center=2')
    const hash = viewHash(tiny, state, HOME, 2)
    expect(hash).not.toContain(String(tiny.origin[0]))
    expect(readView(tiny, hash)).toEqual({ state, camera: HOME, picked: 2 })
    const bad = readView(
      tiny,
      '#model=bogus&color=rgb&segment=42&view=tiles&zoom=999&h=0,-1&return=-1&palette=__proto__',
    )
    expect(bad.state.mode).toBe('points')
    expect(bad.state.attribute).toBe('height')
    expect(bad.state.filters).toEqual(NO_FILTERS)
    expect(bad.camera).toEqual(HOME)
    expect(bad.picked).toBeNull()
  })
})
describe('Local survey directory', () => {
  const header = (sizes: number[]) => ('PGMAPS-NAZKO-1\n' + sizes.join(',')).padEnd(512)
  it('recognizes the combined file and rejects extra records or unverified contents', async () => {
    const sizes = Array.from({ length: 29 }, (_, i) => 100 + i)
    const parts = sizes.map((n) => new Uint8Array(n))
    const name = 'PGMAPS-LIDAR-1\n' + sizes.join(',')
    expect(await surveyDirectory(new Blob([name.padEnd(512), ...parts]))).toHaveLength(29)
    await expect(surveyDirectory(new Blob([header(sizes), ...parts]))).rejects.toThrow()
    await expect(surveyDirectory(new Blob([(name + '\nmore').padEnd(512), ...parts]))).rejects.toThrow()
    await expect(verifiedBytes(new Blob([Uint8Array.from(gzipSync('wrong data'))]), 0)).rejects.toThrow(
      /reviewed source/,
    )
    await expect(verifiedBytes(new Blob([Uint8Array.from(gzipSync(new Uint8Array(100001)))]), 1)).rejects.toThrow(
      /size limit/,
    )
  })
  it('indexes local ranges and refuses bad bounds before any decoding', async () => {
    const sizes = Array.from({ length: 27 }, (_, i) => 100 + i)
    const blob = new Blob([header(sizes), ...sizes.map((n, i) => new Uint8Array(n).fill(i))])
    const parts = await surveyDirectory(blob)
    expect(parts.map((p) => p.size)).toEqual(sizes)
    expect(new Uint8Array(await parts[26].arrayBuffer())[0]).toBe(26)
    await expect(surveyDirectory(new Blob(['other']))).rejects.toThrow()
    await expect(surveyDirectory(blob.slice(0, -1))).rejects.toThrow()
    await expect(surveyDirectory(new Blob([header([Number.MAX_SAFE_INTEGER, ...sizes.slice(1)])]))).rejects.toThrow()
  })
})
