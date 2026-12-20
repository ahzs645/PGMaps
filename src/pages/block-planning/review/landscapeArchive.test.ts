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
    expect(landscapeOn(map, shape, '2020-12-17').kind).toBe('no-edition')
    const published = landscapeOn(map, shape, '2020-12-18')
    expect(published.kind).toBe('located')
    if (published.kind === 'located') {
      expect(published.observed).toBeUndefined()
      expect(published.hits[0].stock).toBeUndefined()
      expect(published.hits[0].old?.oldHa).toBeGreaterThan(0)
      expect(published.hits[0].young?.year).toBe(2018)
    }
    expect(editionOn(map, '2021-02-08')).toBeNull()
    expect(editionOn(map, '2021-02-09')?.observed).toBe('2019-12-31')
    expect(editionOn(map, '2024-02-27')?.observed).toBe('2019-12-31')
    expect(editionOn(map, '2024-02-28')?.observed).toBe('2022-12-31')
    const later = { ...map.editions[1], observed: '2025-12-31', available: '2024-02-28' }
    expect(editionOn({ ...map, editions: [later, ...map.editions].reverse() }, '2024-07-26')?.observed).toBe(
      '2022-12-31',
    )
    expect(() => editionOn(map, '2024-02-30')).toThrow()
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
    expect(map.editions).toHaveLength(2)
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
