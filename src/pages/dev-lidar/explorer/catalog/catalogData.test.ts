import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { ForestData } from '../../forestry'
import type { InventoryData } from '../../inventory/types'
import { toMetric } from '@/lib/lidar/sourceGrids'
import { NAZKO, type Cloud } from '../cloud'
import { catalogPlots, canopyCells, matchesPlot, sortPlots } from './catalogData'

const inventory: InventoryData = JSON.parse(
  readFileSync(new URL('../../inventory/inventory.generated.json', import.meta.url), 'utf8'),
)
const forest: ForestData = JSON.parse(readFileSync(new URL('../../forestry.generated.json', import.meta.url), 'utf8'))
const cores = inventory.support.features.map((f) => String(f.properties!.id))
const corner = inventory.support.features[1].geometry.coordinates[0][0]
const active: Cloud = {
  id: '1-19',
  label: 'BC core 1-19',
  crs: 3157,
  size: 50,
  origin: toMetric(corner[0], corner[1]).map(Math.round) as [number, number],
  ids: new Uint32Array(157614),
  sourceCount: 157614,
  source: inventory.source_sha256,
  positions: new Float32Array(),
  heightRange: [0, 40],
  models: ['sat', 'forainet', 'fora-fixed', 'fora-variable'].map((id) => ({
    id,
    label: id,
    instance: new Int32Array(),
  })),
}
const rows = catalogPlots(cores, active, inventory)

describe('LiDAR plot discovery', () => {
  it('only lists registered assets and retains the real survey totals and sparse core', () => {
    expect(rows).toHaveLength(7)
    expect(rows.every((p) => p.models.length === 4 && p.survey === 'pg')).toBe(true)
    expect(rows.reduce((total, p) => total + (p.count ?? 0), 0)).toEqual(607489)
    expect(rows.find((p) => p.id === '0-28')?.count).toBe(660)
    expect(catalogPlots(['1-19'], active, inventory).map((p) => p.id)).toEqual(['1-19'])
  })

  it('uses the original 50 m footprints and maps the SAT candidate tops back into each core', () => {
    expect(rows.flatMap((p) => p.apices)).toHaveLength(763)
    for (const [i, p] of rows.entries()) {
      const [x, y] = p.origin!
      const [cx, cy] = toMetric(...p.centre!)
      expect(cx - x).toBeCloseTo(25, 3)
      expect(cy - y).toBeCloseTo(25, 3)
      const xy = inventory.support.features[i].geometry.coordinates[0][2]
      const [east, north] = toMetric(xy[0], xy[1])
      expect(east - x).toBeCloseTo(50, 3)
      expect(north - y).toBeCloseTo(50, 3)
      expect(p.apices.every(([u, v, h]) => Math.min(u, v) >= -0.01 && Math.max(u, v) <= 50.01 && h >= 5)).toBe(true)
    }
  })
  it('keeps the two surveys distinct and only adds the optional preview when registered', () => {
    const mixed = catalogPlots([...cores, NAZKO], active, inventory)
    const added = mixed.at(-1)!
    expect(added).toMatchObject({ id: NAZKO, count: 199717, sourceCount: 20327256, survey: 'nazko' })
    expect(added.distance).toBeGreaterThan(100000)
    expect(added.distance).toBeLessThan(250000)
    expect(mixed.filter((p) => matchesPlot(p, 'uAv 2024-10', 'fm'))).toEqual([added])
    expect(sortPlots(mixed, 'date')[0]).toBe(added)
    const attached: Cloud = { ...active, id: NAZKO, origin: [1163611, 886089], crs: 3005, detailTile: 13 }
    expect(catalogPlots([NAZKO], attached, inventory)[0]).toMatchObject({ origin: attached.origin, count: 199717 })
  })
  it('leaves unplaced entries unlocated', () => {
    const absent = catalogPlots(cores, active, null)[0]
    expect(absent.centre).toBeNull()
    expect(absent.distance).toBeNull()
  })
  it('never takes the counts or the position of an opened file for a published plot', () => {
    const local = { normalized: true, originZ: 0, segments: false, withheld: 0, format: 6 }
    const file: Cloud = { ...active, local, origin: [600000, 6000000], ids: new Uint32Array(5) }
    const listed = catalogPlots(cores, file, inventory).find((p) => p.id === '1-19')!
    expect(listed).toMatchObject({ count: 157614, distance: null })
    expect(listed.origin).toEqual(active.origin)
  })
  it('filters inclusive survey dates and source counts independently of the loaded sample', () => {
    const all = catalogPlots([...cores, NAZKO, '3792', '3793'], active, inventory)
    const range = { from: '2024-04-06', through: '2024-10-05', points: [20327256, 24348492] as [number, number] }
    expect(all.filter((p) => matchesPlot(p, '', 'fm', range)).map((p) => p.id)).toEqual([NAZKO, '3792'])
    expect(all.filter((p) => matchesPlot(p, 'revelstoke', '', { from: '2025-05-10' })).map((p) => p.id)).toEqual([
      '3793',
    ])
    expect(all.filter((p) => matchesPlot(p, '', '', { through: '2024-04-06' })).map((p) => p.id)).toEqual(['3792'])
    expect(all.filter((p) => matchesPlot(p, '', '', { points: [660, 660] })).map((p) => p.id)).toEqual(['0-28'])
    expect(matchesPlot({ ...rows[0], sourceCount: null }, '', '', { points: [0, 1000] })).toBe(false)
    expect(matchesPlot({ ...rows[0], sourceCount: null }, '', '', {})).toBe(true)
  })
  it('keeps the two Revelstoke surveys separate and never places them in the core grid', () => {
    const pre: Cloud = {
      ...active,
      id: '3792',
      origin: [402050, 5693542],
      crs: 26911,
      size: 80,
      positions: new Float32Array([0, 0, 0, 79, 78, 1]),
      models: [],
    }
    const mixed = catalogPlots([...cores, '3792', '3793'], pre, inventory)
    const ordered = sortPlots(mixed, 'distance')
    expect(ordered.slice(0, 2).map((p) => p.id)).toEqual(['3792', '3793'])
    expect(ordered[0]).toMatchObject({ sourceCount: 24348492, survey: '3792' })
    expect(ordered[1]).toMatchObject({ sourceCount: 36579544, survey: '3793', distance: null, companion: true })
    expect(matchesPlot(ordered[1], 'post-thinning 2025-05-10', '')).toBe(true)
    expect(matchesPlot(ordered[0], 'forest pre 3792', '')).toBe(true)
    expect(matchesPlot(ordered[1], 'confidence 3793', 'sat')).toBe(true)
    expect(matchesPlot(ordered[1], 'L2', 'fm')).toBe(true)
    expect(matchesPlot(ordered[0], 'L2', 'fm')).toBe(false)
    expect(sortPlots(mixed, 'count')[0].id).toBe('3793')
    expect(ordered[0].site?.bounds).not.toEqual(ordered[1].site?.bounds)
  })
  it('supports multi-word, place, date and model searches plus numeric and distance order', () => {
    expect(rows.filter((p) => matchesPlot(p, '  GEORGE 2024-07   4-12 ', 'forainet')).map((p) => p.id)).toEqual([
      '4-12',
    ])
    expect(rows.filter((p) => matchesPlot(p, 'RGB', 'sat'))).toEqual([])
    expect(sortPlots(rows, 'count').at(-1)?.id).toBe('0-28')
    expect(sortPlots(rows, 'name').map((p) => p.id)).toEqual(cores)
    const sorted = sortPlots(rows, 'distance')
    expect(sorted[0].distance).toBe(0)
    expect(sorted[1].distance).toBeCloseTo(380, 0)
    expect(rows[0].id).toBe('0-28')
  })
  it('only uses the 924 matching canopy cells as context and preserves missing observations', () => {
    const cells = canopyCells(forest, inventory.source_sha256)
    expect(cells).toHaveLength(924)
    expect(cells[0]).toMatchObject({ x: 511498, y: 5972365, value: 88.36 })
    expect(cells.some((p) => p.value === 0)).toBe(true)
    expect(() => canopyCells(forest, 'different-source')).toThrow()
  })
})
