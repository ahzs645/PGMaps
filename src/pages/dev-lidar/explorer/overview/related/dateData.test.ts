import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { InventoryData } from '../../../inventory/types'
import { toMetric } from '@/lib/lidar/sourceGrids'
import { resolveRamp } from '../../attributes'
import type { Cloud } from '../../cloud'
import { contains, dateGeometry, heightBands, prepareDates } from './dateData'
import { hasDates, nearestCores, REVELSTOKE, type SurveyId } from './surveys'

function fixture(id: SurveyId, z: number[]): Cloud {
  return {
    id,
    label: 'Test ' + id,
    origin: id === '3792' ? [402050, 5693542] : [402051.25, 5693540],
    crs: 26911,
    size: 80,
    ids: Uint32Array.from(z, (_, i) => 1000 - i),
    source: 'fixture',
    sourceCount: REVELSTOKE[id].count,
    heightRange: [Math.min(...z), Math.max(...z)],
    positions: Float32Array.from(z.flatMap((v, i) => [i, i * 2, v])),
    rgb: Uint8Array.from(z.flatMap((_, i) => [i, i + 1, i + 2])),
    models: [],
  }
}
const pre = fixture('3792', [-0.1, 0, 0.99, 1, 2, 4])
const post = fixture('3793', [0, 3, 4])
const pair = prepareDates(post, pre)
const scale = resolveRamp(pair.domain, 'Viridis')

describe('Revelstoke survey pair', () => {
  it('uses the acquisition dates, a single unmodified horizontal frame and full signed Z extent', () => {
    const [before, after] = pair.samples
    expect(before.record.date).toBe('6 Apr 2024')
    expect(after.record.date).toBe('10 May 2025')
    expect(before.cloud).toBe(pre)
    expect(after.cloud).toBe(post)
    expect(pair.bounds).toEqual([0, -2, Math.fround(-0.1), 5, 10, 4])
    expect(pair.domain).toEqual([Math.fround(-0.1), 4])
    expect(after.shift).toEqual([1.25, -2])
    const a = dateGeometry(pair, 0, null, scale),
      b = dateGeometry(pair, 1, null, scale)
    expect(a.positions).toBe(pre.positions)
    expect(dateGeometry(pair, 0, null, null).colors).toBe(pre.rgb)
    expect(b.positions).not.toBe(post.positions)
    expect(a.colors.slice(3, 6)).toEqual(b.colors.slice(0, 3))
    expect(b.positions.slice(0, 3)).toEqual(Float32Array.of(1.25, -2, 0))
    expect(post.positions.slice(0, 3)).toEqual(Float32Array.of(0, 0, 0))
    expect(dateGeometry(pair, 1, null, null).colors).toEqual(post.rgb)
    expect(before.median).toBeCloseTo(0.995, 7)
    expect(before.p95).toBeCloseTo(3.5)
    expect(after.p95).toBeCloseTo(3.9)
  })
  it('uses half-open bands, one closed top edge, independent denominators and precise return IDs', () => {
    const bands = heightBands(pair, 2)
    expect(bands.map((b) => b.counts)).toEqual([
      [1, 0],
      [3, 1],
      [2, 2],
    ])
    expect(bands[1].shares).toEqual([0.5, 1 / 3])
    expect(contains(2, bands[1])).toBe(false)
    expect(contains(4, bands[2])).toBe(true)
    const cut = dateGeometry(pair, 0, bands[1], scale, 2)
    expect(cut.count).toBe(3)
    expect([...cut.indices]).toEqual([1, 2])
    expect([...cut.indices.map((i) => pre.ids[i])]).toEqual([999, 998])
    expect(dateGeometry(pair, 1, bands[0], scale).positions).toHaveLength(0)
    expect(dateGeometry(pair, 1, bands[2], null).colors).toEqual(Uint8Array.of(1, 2, 3, 2, 3, 4))
    for (const width of [1, 2, 5] as const)
      for (const side of [0, 1] as const) {
        const bins = heightBands(pair, width)
        expect(bins.reduce((n, b) => n + b.shares[side], 0)).toBeCloseTo(1)
        const rows = bins.flatMap((b) => [...dateGeometry(pair, side, b, scale).indices])
        expect(rows).toEqual([...pair.samples[side].heights.keys()])
      }
  })
  it('keeps flat surfaces valid, including a single return in each sample', () => {
    const flat = prepareDates(fixture('3792', [0]), fixture('3793', [0]))
    expect(heightBands(flat, 2)).toMatchObject([{ counts: [1, 1], shares: [1, 1] }])
    expect(flat.samples[0]).toMatchObject({ median: 0, p95: 0 })
    expect(dateGeometry(flat, 0, null, resolveRamp(flat.domain, 'Forest')).colors.length).toBe(3)
  })
  it('refuses unrelated sources, incompatible coordinates, missing data or single-sided RGB', () => {
    expect(() => prepareDates(pre, pre)).toThrow(/3792 and 3793/)
    expect(() => prepareDates(pre, { ...post, crs: 3157 })).toThrow(/UTM 11N/)
    expect(() =>
      prepareDates(pre, { ...post, local: { normalized: false, originZ: 0, segments: false, withheld: 0, format: 3 } }),
    ).toThrow(/normalized/)
    expect(() => prepareDates(pre, { ...post, positions: new Float32Array(0) })).toThrow(/incomplete/)
    expect(() => prepareDates(pre, fixture('3793', [NaN]))).toThrow(/invalid coordinates/)
    const single = prepareDates(pre, { ...post, rgb: undefined })
    expect(single.rgb).toBe(false)
    expect(() => dateGeometry(single, 0, null, null)).toThrow(/RGB/)
    expect(() => dateGeometry(pair, 0, null, scale, 0)).toThrow(/positive/)
    expect(hasDates(['3792', 'local', 'nazko'])).toBe(false)
    expect(hasDates(['3793', '3792'])).toBe(true)
  })
})

describe('Nearby inventory cores', () => {
  const inventory: InventoryData = JSON.parse(
    readFileSync(new URL('../../../inventory/inventory.generated.json', import.meta.url), 'utf8'),
  )
  const centres = new Map(
    inventory.support.features.map((f) => {
      const [lon, lat] = f.geometry.coordinates[0][0]
      const [x, y] = toMetric(lon, lat)
      return [String(f.properties!.id), [x + 25, y + 25]]
    }),
  )
  it('agrees with projected centre distances for all seven real 50 m inventory footprints', () => {
    const plots = [...centres.keys(), 'nazko', '3792', 'local', '1-19']
    for (const [id, [x, y]] of centres) {
      const rows = nearestCores(id, plots)
      expect(rows).toHaveLength(6)
      const distances = rows.map((r) => r.metres)
      expect(distances).toEqual([...distances].sort((a, b) => a - b))
      for (const row of rows) {
        const [e, n] = centres.get(row.id)!
        expect(row.metres).toBeCloseTo(Math.hypot(e - x, n - y), 3)
      }
    }
    expect(nearestCores('1-19', plots)[0].id).toBe('4-12')
    expect(nearestCores('1-19', ['1-19', '14-6']).map((p) => p.id)).toEqual(['14-6'])
    expect(nearestCores('3792', plots)).toEqual([])
  })
})
