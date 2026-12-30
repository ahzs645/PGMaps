import { describe, expect, it } from 'vitest'
import { readPackage } from './package'
import { packWells, wellFilter, wellsOf, WELL_LOGS } from './publicWells'
import { readHole, readSites } from './sites'

const box = { west: -123, south: 53.9, east: -122.9, north: 54 }
const row = (tag: number, lon: number, from: number | null, to: number, words: string, more = {}) => ({
  geometry: { type: 'Point', coordinates: [lon, 53.95] },
  properties: { WELL_TAG_NUMBER: tag, LITHOLOGY_FROM: from, LITHOLOGY_TO: to, LITHOLOGY_RAW_DATA: words, ...more },
})
const rows = [
  row(2, -122.99, 0, 10, 'sand'),
  row(1, -122.95, 10, 100, 'bedrock, "grey"', { LITHOLOGY_DESCRIPTION: 'Bedrock', LITHOLOGY_MATERIAL: 'shale' }),
  row(1, -122.95, 0, 10, 'blue clay', { FINISHED_WELL_DEPTH: 120 }),
  row(3, -122.95, null, 10, 'gravel'),
  row(4, -122.95, 5, 5, 'gravel'),
  { ...row(5, 0, 0, 5, 'gravel'), geometry: null },
]

describe('public water wells as a package', () => {
  it('asks for no owner or street', () => {
    expect(WELL_LOGS.propertyName).not.toMatch(/OWNER|STREET|ADDRESS|NAME/)
    expect(wellFilter(box)).toBe("BBOX(GEOMETRY,-123.0000,53.9000,-122.9000,54.0000,'EPSG:4326')")
  })
  it('reads feet as metres, the middle of the area first', () => {
    const wells = wellsOf(rows, box)
    expect(wells.map(({ tag }) => tag)).toEqual([1, 2])
    expect(wells[0].depth).toBeCloseTo(36.576)
    expect(wells[0].log[0]).toMatchObject({ to: expect.closeTo(30.48), unit: 'bedrock, "grey", shale' })
  })
  it('makes a package the explorer opens', () => {
    const data = readPackage(packWells(wellsOf(rows, box), 'Public water wells', '2026-12-29'))
    const sites = readSites(data)
    expect(sites).toHaveLength(2)
    expect(sites[0]).toMatchObject({ name: 'Well 1', property: 'Public water wells', elevation: null, dip: -90 })
    expect(readHole(data, sites[0]).log).toEqual([
      { from: 0, to: 3.05, group: 0, unit: 'blue clay' },
      { from: 3.05, to: 30.48, group: 2, unit: 'bedrock, "grey", shale' },
    ])
    expect(data.sections).toBeNull()
  })
})
