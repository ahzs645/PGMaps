import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { albersToLngLat } from '@/lib/geo/bcAlbers'
import { samplePlan, parsePlan, type Shape } from '../plan'
import { saveHistory } from '../edits'
import { historyCurrent, newEvent } from './history'
import { decodeLandscape, editionOn, landscapeOn, locateLandscape, type LandscapeArchive } from './landscapeArchive'

const bytes = readFileSync('packages/legal-rules/observations/pg-history.bin')
const map = decodeLandscape(bytes)
const plan = samplePlan()
const shape = plan.blocks[0].shapes[0].geometry

describe('archived Prince George maps', () => {
  it('gates the boundary, publication, inventory and documented availability independently', () => {
    expect(landscapeOn(map, shape, '2014-12-11').kind).toBe('no-map')
    expect(landscapeOn(map, shape, '2020-02-04').kind).toBe('no-edition')
    const early = landscapeOn(map, shape, '2020-12-17')
    expect(early.kind).toBe('located')
    if (early.kind === 'located') {
      expect(early.observed).toBe('2018-12-31')
      expect(early.hits[0].old).toBeNull()
      expect(early.hits[0].young).toBeNull()
    }
    const published = landscapeOn(map, shape, '2020-12-18')
    expect(published.kind).toBe('located')
    if (published.kind === 'located') {
      expect(published.observed).toBe('2018-12-31')
      expect(published.hits[0].stock?.base).toBeGreaterThan(0)
      expect(published.hits[0].old?.oldHa).toBeGreaterThan(0)
      expect(published.hits[0].young?.year).toBe(2018)
    }
    const later = { ...map.editions[1], observed: '2025-12-31', available: '2024-02-28' }
    expect(editionOn({ ...map, editions: [later, ...map.editions].reverse() }, '2024-07-26')?.observed).toBe(
      '2022-12-31',
    )
    expect(() => editionOn(map, '2024-02-30')).toThrow()
  })

  it.each([
    ['2020-02-04', '2020-02-05', 2018],
    ['2021-02-08', '2021-02-09', 2019],
    ['2022-06-09', '2022-06-10', 2020],
    ['2023-06-06', '2023-06-07', 2021],
    ['2024-02-27', '2024-02-28', 2022],
    ['2025-05-28', '2025-05-29', 2023],
    ['2026-05-26', '2026-05-27', 2024],
  ] as const)('uses the annual edition only after %s', (before, available, year) => {
    expect(editionOn(map, before)?.observed).toBe(year === 2018 ? undefined : year - 1 + '-12-31')
    expect(editionOn(map, available)?.observed).toBe(year + '-12-31')
  })

  it.each([
    ['2021-01-13', '2021-01-14', 6, 9],
    ['2024-12-19', '2024-12-20', 9, 12],
  ] as const)(
    'changes land coverage independently after %s without changing gross hectares',
    (before, after, from, to) => {
      const reversed = { ...map, editions: [...map.editions].reverse() }
      const first = editionOn(reversed, before)!
      const next = editionOn(reversed, after)!
      expect(first.observed).toEqual(next.observed)
      expect(first.tenure.shift).toBe(from)
      expect(next.tenure.shift).toBe(to)
      expect(first.rows).not.toEqual(next.rows)
      const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0)
      first.rows.forEach((r, i) => {
        const n = next.rows[i]
        expect(sum(r.patches) + sum(r.excluded)).toBe(sum(n.patches) + sum(n.excluded))
        if (r.stock && n.stock) {
          expect(r.stock.old + r.stock.removedOld).toBe(n.stock.old + n.stock.removedOld)
          expect(r.stock.interior + r.stock.removedInterior).toBe(n.stock.interior + n.stock.removedInterior)
          expect(r.stock.base + sum(r.stock.excluded)).toBe(n.stock.base + sum(n.stock.excluded))
        }
      })
    },
  )

  it('locates the sample independently of the plan defaults and preserves the dated footprint per event', () => {
    const block = plan.blocks[0]
    const event = newEvent(plan, block, 'approval', '2024-07-26', [])
    const footprintRecord = { available: '2024-07-01', source: 'Decision map v2' }
    const saved = parsePlan(JSON.parse(JSON.stringify(saveHistory(plan, { ...event, footprintRecord }))))
    const entry = saved.history![0]
    expect(entry.footprintRecord).toEqual(footprintRecord)
    const preview = landscapeOn(map, shape, event.review.date)
    const confirmed = landscapeOn(map, shape, event.review.date, entry.footprintRecord)
    expect(confirmed.kind).toBe('located')
    if (confirmed.kind === 'located' && preview.kind === 'located') {
      expect(preview.footprint).toBeUndefined()
      expect(confirmed.footprint).toEqual(footprintRecord)
      expect(confirmed.hits[0].ndu).toBe('Moist Interior - Plateau')
      expect(confirmed.hits[0].stock?.old).toBeGreaterThan(0)
      expect(confirmed.hits[0].patches?.length).toBe(5)
      expect(confirmed.hits).toEqual(preview.hits)
    }
    expect(landscapeOn(map, shape, '2024-06-30', entry.footprintRecord)).toEqual({ kind: 'late-footprint' })
    expect(historyCurrent(saved, entry)).toBe(true)
    saved.blocks[0].shapes[0].geometry = box(0, 0, 2, 2)
    expect(historyCurrent(saved, entry)).toBe(false)
  })

  it('keeps repeated mBEC and patch totals at their respective reporting scales', () => {
    expect(map.editions).toHaveLength(9)
    for (const edition of map.editions) {
      const stocks = new Map(),
        patches = new Map()
      map.keys.forEach(([district, unit, ndu], i) => {
        const r = edition.rows[i]
        const key = district + unit
        if (unit) {
          expect(r.stock?.base).toBeGreaterThan(0)
          if (stocks.has(key)) expect(r.stock).toEqual(stocks.get(key))
          stocks.set(key, r.stock)
        } else expect(r.stock).toBeNull()
        if (patches.has(district + ndu)) expect(r.patches).toEqual(patches.get(district + ndu))
        patches.set(district + ndu, r.patches)
      })
      expect(stocks.size).toBe(49)
      expect(patches.size).toBeGreaterThanOrEqual(14)
    }
    expect(() => decodeLandscape(bytes.subarray(0, 90))).toThrow()
  })
})

function ring(x: number, y: number, w: number, h: number) {
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
    [x, y],
  ].map(([c, r]) => albersToLngLat(map.x + c * 25, map.y - r * 25))
}
function box(x: number, y: number, w: number, h: number): Shape {
  return { type: 'Polygon', coordinates: [ring(x, y, w, h)] }
}

it('counts cell centres once across units, holes, disjoint parts, slivers and outside ground', () => {
  const runs = new DataView(new ArrayBuffer(32))
  for (let r = 0; r < 4; r++) {
    ;[2, 1, 4, 2].forEach((v, i) => runs.setUint16(8 * r + 2 * i, v, true))
  }
  const grid: LandscapeArchive = {
    ...map,
    keys: map.keys.slice(0, 2),
    width: 4,
    height: 4,
    runs,
    offsets: new Uint32Array([0, 8, 16, 24, 32]),
  }
  const counts = (g: Shape) => [...locateLandscape(grid, g).cells]
  expect(counts(box(-1, -1, 6, 6))).toEqual([20, 8, 8])
  expect(counts({ type: 'Polygon', coordinates: [ring(0, 0, 4, 4), ring(1, 1, 2, 2)] })).toEqual([0, 6, 6])
  expect(counts({ type: 'MultiPolygon', coordinates: [[ring(0, 0, 1, 1)], [ring(2, 2, 2, 2)]] })).toEqual([0, 1, 4])
  expect(landscapeOn(grid, box(0, 0, 0.2, 0.2), '2024-05-01').kind).toBe('too-small')
  expect(landscapeOn(grid, box(8, 8, 2, 2), '2024-05-01').kind).toBe('outside')
})

it('uses just the selected mask for the footprint and keeps unresolved cells separate', () => {
  // The first centre belongs to a tree farm only in the second mask.
  const runs = new DataView(new ArrayBuffer(20))
  for (let i = 0; i < 5; i++) {
    runs.setUint16(4 * i, i + 1, true)
    runs.setUint16(4 * i + 2, 1 | (i === 0 ? 2 << 9 : 0) | ((i + 1) << 12), true)
  }
  const grid = { ...map, width: 5, height: 1, runs, offsets: new Uint32Array([0, 20]) }
  const read = (date: string) => {
    const result = landscapeOn(grid, box(0, 0, 5, 1), date)
    if (result.kind !== 'located') throw Error(result.kind)
    expect(result.hits[0].cells).toBe(5)
    return result.land
  }
  expect(read('2021-01-13')?.excluded).toEqual([0, 0, 0, 0])
  expect(read('2024-12-19')).toMatchObject({ source: 'agreements', excluded: [0, 1 / 16, 0, 0], unresolved: 0 })
  expect(read('2024-12-20')).toMatchObject({
    source: 'ownership',
    excluded: [1 / 16, 1 / 16, 1 / 16, 1 / 16],
    unresolved: 1 / 16,
  })
})

it('reads known land classes on the archived grid on each side of a cutoff', () => {
  // Single cells sampled from the source rasters, independent of the packed runs.
  const read = (x: number, y: number, date: string) => {
    const result = landscapeOn(map, box(x, y, 1, 1), date)
    if (result.kind !== 'located') throw Error(result.kind)
    return result.land
  }
  expect(read(15478, 17380, '2021-01-13')?.excluded).toEqual([0, 0, 0, 0])
  expect(read(15478, 17380, '2021-01-14')?.excluded).toEqual([0, 1 / 16, 0, 0])
  for (const [i, [x, y]] of [
    [4611, 4815],
    [16437, 9580],
    [8049, 9955],
    [10966, 9690],
  ].entries()) {
    expect(read(x, y, '2024-12-19')?.excluded).toEqual([0, i === 1 ? 1 / 16 : 0, 0, 0])
    const expected = [0, 0, 0, 0]
    expected[i] = 1 / 16
    expect(read(x, y, '2024-12-20')?.excluded).toEqual(expected)
  }
  expect(read(10512, 12375, '2024-12-20')).toMatchObject({ unresolved: 1 / 16, excluded: [0, 0, 0, 0] })
})
