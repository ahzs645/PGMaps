// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { CityData } from '../sceneData'
import { readCompletions, type CompletionData } from './index'
import { corridorJson } from '@/pages/dev-corridor/testing/corridorFile'

const city: CityData = corridorJson('city-8km/downtown.json')
const raw: CompletionData & {
  labels: number
  addresses: number
  matched: number
  sceneAsOf: string
  checksum: string
} = corridorJson('city-8km/completions/completed.json')

describe('Municipal new-build permits marked completed', () => {
  it('keeps only civic indices, completion years and permit categories', () => {
    const data = readCompletions(city, raw)!
    expect(Object.keys(data).sort()).toEqual(['asOf', 'citywide', 'records'])
    expect(data.asOf).toBe('2026-12-31')
    expect(data.citywide).toBe(2181)
    expect(data.records).toHaveLength(571)
    expect(data.records.every((row) => Object.keys(row).sort().join(',') === 'index,type,year')).toBe(true)
    const counts = (key: 'type' | 'year') => {
      const values: Record<string, number> = {}
      for (const row of data.records) values[row[key]] = (values[row[key]] ?? 0) + 1
      return values
    }
    expect(counts('type')).toEqual({
      'Single-family': 331,
      'Multi-family': 87,
      Duplex: 41,
      Commercial: 58,
      Industrial: 27,
      Institutional: 14,
      'Mobile home': 13,
    })
    expect(Object.values(counts('year'))).toEqual([7, 18, 22, 30, 46, 62, 34, 41, 44, 56, 48, 36, 48, 27, 52])
    expect([data.records[0].year, data.records[data.records.length - 1].year]).toEqual([2012, 2026])
  })
  it('preserves separate files with identical display facts and repeated labels across years', () => {
    const data = readCompletions(city, raw)!
    const labels = new Set(data.records.map((r) => r.index))
    expect(labels.size).toBe(448)
    const sites = [...labels].map((index) => data.records.filter((r) => r.index === index))
    expect(sites.filter((rows) => rows.length > 1)).toHaveLength(43)
    expect(sites.filter((rows) => new Set(rows.map((r) => r.year)).size > 1)).toHaveLength(14)
    expect(Math.max(...sites.map((rows) => rows.length))).toBe(29)
    expect(new Set(data.records.map((r) => JSON.stringify(r))).size).toBe(469)
  })
  it('rejects a reordered, moved or renamed civic label even with the same edition and count', () => {
    const [first, second, ...rest] = city.addresses
    expect(readCompletions({ ...city, addresses: [second, first, ...rest] }, raw)).toBeNull()
    expect(
      readCompletions({ ...city, addresses: [{ ...first, name: first.name + 'x' }, second, ...rest] }, raw),
    ).toBeNull()
    expect(
      readCompletions({ ...city, addresses: [{ ...first, at: [first.at[0] + 1, first.at[1]] }, second, ...rest] }, raw),
    ).toBeNull()
    expect(readCompletions({ ...city, asOf: '2027-01-01' }, raw)).toBeNull()
    expect(readCompletions({ ...city, buildings: [] }, raw)).toEqual(readCompletions(city, raw))
  })
  it('never exposes incomplete, corrupt or unexpectedly enriched records', () => {
    for (const bad of [
      null,
      undefined,
      {},
      { ...raw, labels: 139 },
      { ...raw, matched: 189 },
      { ...raw, citywide: 189 },
      { ...raw, asOf: '2026-02-31' },
      { ...raw, checksum: 'invalid' },
      { ...raw, sourceRecords: [] },
    ])
      expect(readCompletions(city, bad)).toBeNull()
    for (const patch of [
      { index: -1 },
      { index: city.addresses.length },
      { year: 2011 },
      { year: 2027 },
      { type: 'Other' },
      { file: 1 },
      { address: 'private' },
    ]) {
      const records = [{ ...raw.records[0], ...patch }, ...raw.records.slice(1)]
      expect(readCompletions(city, { ...raw, records })).toBeNull()
    }
  })
})
