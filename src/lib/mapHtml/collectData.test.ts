import { describe, expect, it } from 'vitest'
import { carriedBy, carryWithMap, type CarriedGrid } from './carried'
import { collectClouds, collectGrids, cutGrid, joined, otherStyles, placeCut, type DataRun } from './collectData'
import { gridOfPieces, gridOnCrs } from './crsGrid'
import type { Box } from './model'
import { unpackCells } from './viewer/grids.js'

const BOUNDS = [512000, 5970000, 512400, 5970200]
const whole = (read: CarriedGrid['read'], more: Partial<CarriedGrid> = {}) => ({
  ...gridOnCrs(3157, BOUNDS, 400, 200),
  ...{ id: 'height', group: 'height', label: 'Height', name: 'Height', quantity: 'height', unit: 'm', read },
  style: { kind: 'ramp' as const, min: 0, max: 40, colors: ['#000', '#fff'] },
  ...more,
})
const job = (view: Box | null = null) => {
  const notes: string[] = []
  const run: DataRun = { view, note: (text) => notes.push(text), progress: () => {}, check: () => {} }
  return { notes, run, into: { parts: [] as Uint8Array[], length: 0 } }
}

describe('a grid on its own coordinate system', () => {
  it('has corners in degrees and cells in metres', () => {
    const placed = gridOnCrs(3157, BOUNDS, 400, 200)
    expect(placed.cell).toEqual([1, 1])
    expect(placed.corners[0][0]).toBeCloseTo(-122.817, 2)
    expect(placed.corners[0][1]).toBeGreaterThan(placed.corners[2][1])
    expect(placed.native).toEqual({ epsg: 3157, bounds: BOUNDS })
  })

  it('measures cells in degrees on the ground', () => {
    const [across, down] = gridOnCrs(4326, [-123, 53, -122.99, 53.01], 10, 10).cell
    expect(across).toBeCloseTo(67.1, 0)
    expect(down).toBeCloseTo(111.3, 0)
  })
})

describe('pieces side by side', () => {
  const read: string[] = []
  const piece = (name: string, west: number, add: number) => ({
    ...{ west, north: 5970200, width: 200, height: 200 },
    cells: () => {
      read.push(name)
      return Float32Array.from({ length: 40_000 }, (_, i) => (i % 200) + add)
    },
  })
  const grid = gridOfPieces(3157, [1, 1], [piece('west', 512000, 0), piece('east', 512200, 1000)])

  it('join on one grid', async () => {
    expect([grid.width, grid.height]).toEqual([400, 200])
    const { values, cut } = await grid.read({ left: 198, top: 3, width: 4, height: 1, every: 1 })
    expect(cut).toBe(true)
    expect([...(values as Float32Array)]).toEqual([198, 199, 1000, 1001])
  })

  it('are left unread where the cut does not touch them, and thinned as they are read', async () => {
    read.length = 0
    const { values } = await grid.read({ left: 210, top: 0, width: 5, height: 2, every: 4 })
    expect(read).toEqual(['east'])
    expect([...(values as Float32Array)].slice(0, 5)).toEqual([1012, 1016, 1020, 1024, 1028])
  })
})

describe('collectGrids', () => {
  const values = Float32Array.from({ length: 80_000 }, (_, i) => (i % 400) / 10)

  it('packs every cell and says where they begin', async () => {
    const { run, into, notes } = job()
    const [first, second] = await collectGrids(
      [whole(() => ({ values })), whole(() => ({ values }), { id: 'again' })],
      into,
      run,
    )
    expect(notes).toEqual([])
    expect(second.at).toBe(first.bytes)
    const bytes = joined(into).subarray(second.at, second.at + second.bytes)
    expect(unpackCells(bytes, second.width, second.height, second.base, second.step)[399]).toBeCloseTo(39.9, 1)
  })

  it('keeps the cells in view, placed where they were', async () => {
    const [west, north] = gridOnCrs(3157, [512100, 5970000, 512200, 5970100], 1, 1).corners[0]
    const [east, south] = gridOnCrs(3157, [512100, 5970000, 512200, 5970100], 1, 1).corners[2]
    const { run, into } = job([west, south, east, north])
    const [saved] = await collectGrids([whole(() => ({ values }))], into, run)
    expect(saved.width).toBeGreaterThanOrEqual(100)
    expect(saved.width).toBeLessThan(108)
    expect(Math.abs(saved.native!.bounds[0] - 512100)).toBeLessThan(4)
    expect(Math.abs(saved.native!.bounds[3] - 5970100)).toBeLessThan(4)
    const cells = unpackCells(joined(into), saved.width, saved.height, saved.base, saved.step)
    expect(cells[0]).toBeCloseTo((saved.native!.bounds[0] - 512000) / 10, 1)
  })

  it('goes on without a grid that cannot be read, and says so', async () => {
    const { run, into, notes } = job()
    const saved = await collectGrids(
      [whole(() => Promise.reject(new Error('gone'))), whole(() => ({ values }))],
      into,
      run,
    )
    expect(saved).toHaveLength(1)
    expect(notes).toEqual(['“Height” could not be read (gone).'])
  })
})

it('thins a grid past the limit by whole cells, and places what is left', () => {
  const grid = gridOnCrs(3157, [500000, 5960000, 510001, 5970001], 10001, 10001)
  const cut = cutGrid(grid, null, 1_000_000)!
  expect(cut.every).toBe(11)
  expect(cut.width * cut.height).toBeLessThanOrEqual(1_000_000)
  const { native } = placeCut(grid, cut)
  expect(native!.bounds[2] - native!.bounds[0]).toBeCloseTo(cut.width * 11, 3)
  expect(cutGrid(grid, [-100, 50, -99, 51], 1_000_000)).toBeNull()
})

it('says once that several grids were thinned alike', async () => {
  const { run, into, notes } = job()
  const wide = gridOnCrs(3157, [500000, 5960000, 505000, 5960010], 5000, 10)
  const read = () => ({ values: new Float32Array(50_000).fill(3) })
  const names = ['One', 'Two', 'Three', 'Four']
  await collectGrids(
    names.map((name) => ({ ...whole(read), ...wide, name })),
    into,
    run,
  )
  expect(notes).toEqual([
    '“One”, “Two” and 2 more keep one cell of every 2 each way, 2 m apart. Save a smaller view to keep them all.',
  ])
})

it('offers other colours for what they are made for', () => {
  const ramp = { kind: 'ramp' as const, min: 0, max: 40, colors: ['#000', '#fff'] }
  const labels = (quantity: string, unit: string) =>
    otherStyles({ quantity, unit, style: ramp }, 0, 38).map(({ label }) => label)
  expect(labels('height', 'm')).toContain('Block map sheet, 5 m classes')
  expect(labels('slope', '%')).toEqual(['Block map sheet classes'])
  expect(labels('elevation', 'm')).toEqual([])
})

it('keeps the returns in view, and falls back to height for a colouring it has not got', async () => {
  const { run, into, notes } = job([-123, 53, -122, 54])
  const cloud = {
    ...{ id: 'c', group: 'c', label: 'Returns', name: 'Returns', count: 3, base: 600, colouring: 'strength' as const },
    read: () => ({ lng: [-122.5, -122.4, -100], lat: [53.5, 53.6, 53.5], z: [610, 620, 0], kind: [2, 5, 5] }),
  }
  const [saved] = await collectClouds([cloud], into, run)
  expect(saved).toMatchObject({ count: 2, has: ['kind'], colouring: 'z' })
  expect(saved.box[2][0]).toBeCloseTo(610, 1)
  expect(await collectClouds([{ ...cloud, read: () => ({ lng: [0], lat: [0], z: [0] }) }], into, run)).toEqual([])
  expect(notes).toEqual(['“Returns” has no returns in this view.'])
})

it('hands over what every part of a page gives, until it lets go', () => {
  const map = {}
  const canvas = {} as HTMLCanvasElement
  const release = carryWithMap(map, () => ({ grids: [whole(() => ({ values: [] }))], names: { a: 'One' } }))
  carryWithMap(map, () => ({ canvases: [canvas], names: { b: '' } }))
  expect(carriedBy(map)).toMatchObject({ names: { a: 'One', b: '' }, clouds: [] })
  expect(carriedBy(map).canvases.has(canvas)).toBe(true)
  expect(carriedBy(map).legend).toBe(true)
  carryWithMap(map, () => ({ legend: false }))
  expect(carriedBy(map).legend).toBe(false)
  release()
  expect(carriedBy(map).grids).toEqual([])
})
