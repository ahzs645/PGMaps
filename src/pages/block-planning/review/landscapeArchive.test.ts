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

  it.each([
    ['2022-04-13', '2022-04-14', 21, 22],
    ['2023-08-22', '2023-08-23', 22, 23],
  ] as const)('switches the parcel snapshot independently after %s', (before, after, from, to) => {
    const first = editionOn(map, before)!
    const next = editionOn(map, after)!
    expect(first.observed).toBe(next.observed)
    expect(first.parcels?.shift).toBe(from)
    expect(next.parcels?.shift).toBe(to)
    expect(first.rows).not.toEqual(next.rows)
    expect(next.rows.some((r) => r.stock?.excluded[0])).toBe(true)
    for (const r of next.rows) expect(r.excluded.slice(2)).toEqual([0, 0])
  })

  it('rejects future observations even with an earlier window stamp', () => {
    const current = editionOn(map, '2024-07-26')!
    const late = { ...current.parcels!, observed: '2024-07-27' }
    const future = editionOn(map, '2025-02-27')!.severity
    for (const edition of [
      { ...current, parcels: late },
      { ...current, severity: future },
    ]) {
      expect(editionOn({ ...map, editions: [edition] }, '2024-07-26')).toBeNull()
    }
  })

  it('adds only net new hectares, reclassifies whole patches and retains the harvest baseline', () => {
    const baseline = editionOn(map, '2025-02-20')!
    const first = editionOn(map, '2025-02-21')!
    const both = editionOn(map, '2025-02-27')!
    expect(baseline.severity).toHaveLength(0)
    expect(first.severity.map((s) => s.year)).toEqual([2023])
    expect(editionOn(map, '2025-02-26')).toBe(first)
    expect(both.severity.map((s) => s.year)).toEqual([2023, 2024])
    const sum = (x: number[]) => x.reduce((a, b) => a + b, 0)
    for (const [i, r] of both.rows.entries()) {
      const b = baseline.rows[i]
      expect(r.patches).toEqual(b.patches)
      expect(r.stock).toEqual(b.stock)
      expect(sum(r.effects.patches)).toBe(sum(b.patches) + sum(r.effects.added))
      expect(b.effects.added[2]).toBe(0)
      expect(b.effects.stock?.old).toBe(b.stock?.old)
      expect(b.effects.stock?.interior).toBe(b.stock?.interior)
    }
    expect(first.rows.some((r) => r.effects.added[2] > 0)).toBe(true)
    expect(both.rows.some((r, i) => r.effects.added[2] > first.rows[i].effects.added[2])).toBe(true)
    expect(both.rows.some((r) => r.stock && r.effects.stock!.interior < r.stock.interior)).toBe(true)
  })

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
    expect(map.editions).toHaveLength(13)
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
    runs.setUint16(4 * r, 2, true)
    runs.setUint16(4 * r + 2, 4, true)
    runs.setUint16(16 + 4 * r + 2, 1, true)
  }
  const grid: LandscapeArchive = {
    ...map,
    keys: map.keys.slice(0, 2),
    width: 4,
    height: 4,
    runs,
    locations: [1, 2],
    signals: [0, 0],
    offsets: new Uint32Array([0, 4, 8, 12, 16]),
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
  const locations = []
  for (let i = 0; i < 5; i++) {
    runs.setUint16(2 * i, i + 1, true)
    runs.setUint16(10 + 2 * i, i, true)
    locations.push(1 | (i === 0 ? 2 << 9 : 0) | ((i + 1) << 12))
  }
  const grid = {
    ...map,
    locations,
    signals: [0, 0, 0, 0, 0],
    width: 5,
    height: 1,
    runs,
    offsets: new Uint32Array([0, 10]),
  }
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

it('filters overlapping footprint evidence by release, even above bit 31', () => {
  const runs = new DataView(new ArrayBuffer(4))
  runs.setUint16(0, 1, true)
  const bits = (3 << 9) + (1 << 12) + (1 << 23) + (2 << 24) + (3 << 26) + 2 ** 32 + 2 ** 33
  const grid = {
    ...map,
    locations: [1 | (2 << 9)],
    signals: [bits],
    width: 1,
    height: 1,
    runs,
    offsets: new Uint32Array([0, 2]),
  }
  const read = (day: string) => locateLandscape(grid, box(0, 0, 1, 1), day)
  expect(read('2023-08-22').excluded).toEqual([0, 1 / 16, 0, 0])
  expect(read('2023-08-23').excluded).toEqual([1 / 16, 0, 0, 0])
  expect(read('2024-12-20').excluded).toEqual([0, 0, 0, 0])
  expect(read('2024-02-27').disturbance).toMatchObject({ burn: 1 / 16, youngBurn: 0 })
  expect(read('2024-02-28').disturbance).toMatchObject({ burn: 1 / 16, youngBurn: 1 / 16 })
  const fires = (date: string) =>
    read(date)
      .disturbance!.perimeters.filter((f) => f.ha > 0)
      .map((f) => f.year)
  expect(fires('2024-02-09')).toEqual([])
  expect(fires('2024-02-10')).toEqual([2022])
  expect(fires('2024-10-29')).toEqual([2022])
  expect(fires('2024-10-30')).toEqual([2022, 2023])
  expect(read('2025-02-20').disturbance!.severity).toEqual([])
  expect(read('2025-02-21').disturbance!.severity).toMatchObject([{ year: 2023, medium: 1 / 16, high: 0 }])
  expect(read('2025-02-27').disturbance!.severity).toMatchObject([
    { year: 2023, medium: 1 / 16 },
    { year: 2024, high: 1 / 16 },
  ])
})

it('matches independent samples from both parcel changes and both burn maps', () => {
  const cell = (x: number, y: number, date: string) => locateLandscape(map, box(x, y, 1, 1), date)
  expect(cell(9818, 14798, '2022-04-13').excluded[0]).toBe(0)
  expect(cell(9818, 14798, '2022-04-14').excluded[0]).toBe(1 / 16)
  expect(cell(15400, 11596, '2023-08-22').excluded[0]).toBe(0)
  expect(cell(15400, 11596, '2023-08-23').excluded[0]).toBe(1 / 16)
  expect(cell(13559, 13213, '2024-10-29').disturbance?.perimeters.some((p) => p.year === 2023)).toBe(false)
  expect(cell(13559, 13213, '2024-10-30').disturbance?.perimeters.at(-1)).toMatchObject({ year: 2023, ha: 1 / 16 })
  expect(cell(13542, 12692, '2025-02-21').disturbance?.severity[0]).toMatchObject({ year: 2023, high: 1 / 16 })
  expect(cell(10599, 18464, '2025-02-27').disturbance?.severity[1]).toMatchObject({ year: 2024, high: 1 / 16 })
})
