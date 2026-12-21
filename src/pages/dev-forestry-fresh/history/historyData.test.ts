import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { archiveUrl, gridClasses, matchEntries, samplesByLayer, selectedGrid, type HistoryData } from './historyData'

const { archive, historical } = JSON.parse(
  readFileSync(new URL('../data/history.json', import.meta.url), 'utf8'),
) as HistoryData

describe('HectaresBC source grids', () => {
  it('decodes every year and both inventory layers at native resolution and links each to a source', () => {
    const ids = new Set(archive.map(({ id }) => id))
    let count = 0
    for (const area of Object.values(historical.sites)) {
      const samples = samplesByLayer(area)
      expect(samples.size).toBe(36)
      for (const series of ['frames', 'pine', 'livevolume', 'deadvolume'] as const) {
        const rows = series === 'frames' || series === 'pine' ? area[series] : [area.volume[series]]
        for (const row of rows) {
          count++
          expect(ids.has(row.id)).toBe(true)
          expect(samples.get(row.id)).toEqual({ series, year: row.year })
          expect(selectedGrid(area, series, row.year)).toBe(row)
          const pixels = gridClasses(historical, series, row)
          expect(pixels).toHaveLength(10000)
          expect(pixels?.filter(Boolean)).toHaveLength(row.n)
        }
      }
    }
    expect(count).toBe(72)
  })

  it('preserves no-data cells and uses different scales for beetle and inventory values', () => {
    const grid = { id: 'test', year: 2015, n: 4, rle: [1, -9999, 1, 0, 1, 50, 1, 51, 1, 25001] }
    const data = { ...historical, width: 5, height: 1 }
    expect(gridClasses(data, 'frames', grid)).toEqual(new Uint8Array([0, 1, 2, 3, 7]))
    expect(gridClasses(data, 'deadvolume', grid)).toEqual(new Uint8Array([0, 1, 2, 2, 3]))
    expect(gridClasses(data, 'pine', { ...grid, rle: [6, 0] })).toBeNull()
    expect(gridClasses(data, 'livevolume', { ...grid, rle: [4, 0] })).toBeNull()
    expect(selectedGrid(historical.sites.q, 'pine', 1998)).toBeUndefined()
    expect(selectedGrid(historical.sites.pg, 'deadvolume', 2002)?.year).toBe(2019)
  })

  it('uses public ZIPs for every entry and keeps all source notices', () => {
    expect(archive).toHaveLength(2183)
    expect(archive.filter((row) => row.note)).toHaveLength(18)
    expect(new Set(archive.map(archiveUrl)).size).toBe(2183)
    expect(archive.every((row) => /^SHA256E-s\d+--[\da-f]{64}(?:\.\d+)?\.zip$/.test(row.key))).toBe(true)
    const layers = matchEntries(archive, 'forest 2015 allkill', 'Pine beetle')
    expect(layers.map((row) => row.id)).toEqual(['dl_pinebeetle_allkill2015'])
    expect(archiveUrl(layers[0])).toMatch(/^https:\/\/object-arbutus\.alliancecan\.ca\/.+\/annex\//)
    expect(matchEntries(archive, 'pinebeetle_allkill', 'Soils')).toHaveLength(0)
  })
})
