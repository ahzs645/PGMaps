import { describe, expect, it } from 'vitest'

import { matchHubMarket, normalizeHubs } from './ieaHubs'
import { exportPoints, measuredPoints, sortPoints } from './pointTable'

const base = { hub_name: 'North, West', market: 'US', value: null, type: 'less', longitude: -85.2, latitude: 32 }
const input = {
  hubs: [
    base,
    { ...base, type: 'greater2026', value: 1123.25 },
    { ...base, type: 'greater', value: 607, hub_name: 'Other', market: 'Australia' },
  ],
}
const labels = { less: 'Small', greater: 'Large', greater2026: 'Planned' }
const categories = Object.keys(labels)

describe('IEA hubs', () => {
  it('keeps coincident rows, market tags and unknown capacities', () => {
    const [overview, records, locations] = normalizeHubs(input, categories)
    expect(overview.submissionsTotal).toBe(3)
    expect(new Set(locations.map((row) => row.id)).size).toBe(3)
    expect(records[1].locationIds).toEqual([locations[1].id])
    expect(locations[0].measurement).toEqual({ category: 'less', group: 'US', value: null, unit: 'MW' })
    expect(matchHubMarket(records, ' us ')).toEqual(records.slice(0, 2))
    expect(matchHubMarket(records, 'north')).toBe(records)
  })

  it('rejects empty or unfamiliar payloads and invalid measurements', () => {
    for (const shape of [null, {}, { hubs: [] }]) expect(() => normalizeHubs(shape, categories)).toThrow()
    for (const change of [
      { market: '' },
      { latitude: 92 },
      { longitude: null },
      { value: -5 },
      { value: '560' },
      { type: 'unknown' },
    ]) {
      expect(() => normalizeHubs({ hubs: [{ ...base, ...change }] }, categories)).toThrow('Invalid IEA record 1')
    }
  })

  it('sorts unknown MW last in both directions and exports all filtered points without coercing null to zero', () => {
    const rows = measuredPoints(normalizeHubs(input, categories)[2], labels)
    expect(sortPoints(rows, 'value', true).map((row) => row.value)).toEqual([1123.25, 607, null])
    expect(sortPoints(rows, 'value', false).map((row) => row.value)).toEqual([607, 1123.25, null])
    expect(sortPoints(rows, 'group', false)[0].group).toBe('Australia')
    expect(JSON.parse(exportPoints(rows, 'JSON'))).toEqual(rows)
    expect(exportPoints(rows, 'CSV')).toContain('"North, West","US","less","Small","","MW","-85.2","32"')
    const geo = JSON.parse(exportPoints(rows, 'GeoJSON'))
    expect(geo.features).toHaveLength(3)
    expect(geo.features[0].geometry.coordinates).toEqual([-85.2, 32])
    expect(geo.features[0].properties.value).toBeNull()
    expect(geo.features[1].properties.status).toBe('Planned')
  })
})
