import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MAP_APPS } from '@/lib/mapApps/catalogue'
import {
  areaLevels,
  boundaryDirectory,
  canueAggregate,
  labLevels,
  referenceLevels,
  regions,
  type AreaLevel,
} from '@/lib/mapApps/boundaries'
import { referencePlaces, referenceShapes } from '@/lib/mapApps/referenceAreas'
import { mapColours, defaultChoice } from '@/lib/mapApps/colours'
import { openingViews } from '@/lib/mapApps/defaults'
import { getNetworkColor } from '@/maps/airquality/constants'
import { point } from '@/lib/mapApps/places'
import { chapterSwipe, readingChapter } from '@/lib/mapApps/storyNavigation'
import { resultTable } from '@/lib/mapApps/resultTable'
import { readDataset } from '../src/maps/datasets'
import { reader, type Reader } from '../src/maps/source'
import { census, communityData } from '../src/maps/regions'
import snapshot from '../src/maps/labInputs.generated'

function source(level: AreaLevel): GeoJSON.Feature[] {
  // A standalone mobile checkout has the pinned scraper data, without the web build's public/data copies.
  const file = regions[level].file
    .replace('/data/boundaries/CityPG/', 'citypg/output-boundaries/CityPG/')
    .replace('/data/boundaries/', 'bc/boundaries/output/')
    .replace('/data/walkability/', 'walkability/output/')
    .replace('/data/census/', 'census/output/')
  const fixture = new URL('../../../vendor/bcdatamapper/datascrapers/' + file, import.meta.url)
  return JSON.parse(readFileSync(fixture, 'utf8')).features
}
function local(features: GeoJSON.Feature[], rows: unknown[] = []): Reader {
  return {
    ...reader(new AbortController().signal),
    geo: async () => features,
    json: async <T>(url: string) => (url.includes('/canue/') ? { rows } : { vectors: [], data: {} }) as T,
  }
}
describe('shared map geographies', () => {
  it('lists every explorer level and separates local coverage from wider web and measured geographies', () => {
    const ids = boundaryDirectory.map((row) => row.value)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toContain('bcDaSimplified')
    expect(ids).toHaveLength(42)
    expect(boundaryDirectory.filter((row) => row.source.value === 'namedWatershed')).toHaveLength(10)
    expect(boundaryDirectory.find((row) => row.value === 'csd')?.coverage).toBe('Prince George area')
    expect(new Set(referenceLevels)).toEqual(new Set(Object.keys(regions)))
    expect(referenceLevels).toContain('municipality')
    expect(areaLevels('census')).not.toContain('municipality')
    expect(areaLevels('canue')).not.toContain('cd')
  })
  it('resolves the default and reference choices for every map', () => {
    for (const { id } of MAP_APPS) {
      const choices = areaLevels(id) ?? referenceLevels
      expect(choices.length, id).toBeGreaterThan(1)
      expect(new Set(choices).size, id).toBe(choices.length)
      if (id === 'census' || id === 'canue') expect(choices[0]).toBe(openingViews[id].level)
    }
    for (const level of referenceLevels) {
      const rows = referencePlaces(source(level), level)
      expect(rows.length, level).toBeGreaterThan(0)
      expect(
        rows.every((p) => p.title && p.title !== 'undefined' && p.detail[0] !== 'undefined'),
        level,
      ).toBe(true)
    }
  })
  it('uses official annual CHSA values, including zero and absence, independently of monthly readings', async () => {
    const data = source('chsa').slice(0, 3)
    expect(canueAggregate('chsa')).toContain('/bcHealth/chsa/air-quality_2023_aggregate.json')
    const values = [0, 12.567].map((v, i) => ({
      boundaryId: data[i].properties!.CMNTY_HLTH_SERV_AREA_CODE,
      values: { aqfpm_avf__aqfpm_avf23_01: v, aqfpm_01__pm25_jan_23: 7 },
    }))
    const { places } = await census(local(data, values.reverse()), true)
    const c = mapColours('canue', places, defaultChoice('canue', places))
    expect(c.title).toBe('Annual mean PM2.5')
    expect(c.keys.map((k) => k.color.toLowerCase())).toEqual(['#67e8f9', '#ef4444', 'transparent'])
    expect(resultTable(places, places, c).rows.map((r) => r.cells[1])).toEqual([0, 12.567, null])
    expect(mapColours('canue', places, { kind: 'canue', series: 0, index: 0 }).measurement!(places[0])).toBe(7)
    await expect(census(local(data), true)).rejects.toThrow('No matching annual')
  })
  it('opens every census geography on people per square kilometre', async () => {
    for (const level of areaLevels('census')!) {
      const features = source(level)
      const { places } = await census(local(features), false, level)
      const c = mapColours('census', places, defaultChoice('census', places))
      expect(c.title).toBe('Population density')
      expect(places.map(c.measurement!)).toEqual(features.map((f) => f.properties!.populationDensity))
    }
  })
  it('assigns sensor colours by network, excludes holes and counts a shared edge once', () => {
    const geometry: GeoJSON.Polygon = {
      type: 'Polygon',
      coordinates: [
        [
          [0, 0],
          [3, 0],
          [3, 3],
          [0, 3],
          [0, 0],
        ],
        [
          [1, 1],
          [2, 1],
          [2, 2],
          [1, 2],
          [1, 1],
        ],
      ],
    }
    const area = { geometry, layer: 'Areas', title: 'Area', detail: [] }
    const stations = [
      [1.5, 1.5],
      [0, 1],
      [2.5, 2.5],
      [4, 4],
    ].map(([lng, lat], i) => ({
      ...area,
      layer: 'PA',
      geometry: point(lng, lat),
      facts: { station: { network: 'PA', id: String(i), pm25: 10 } },
    }))
    const result = referenceShapes([area, area], stations)
    expect(result.data.features.map((f) => f.properties?.colorValue)).toEqual([2, 0])
    expect(mapColours('air', stations).keys[0].color).toBe(getNetworkColor('PA'))
    expect(referenceShapes([area]).max).toBeUndefined()
  })
  it.each(labLevels)('joins all three web outputs by identifier for %s', async (level) => {
    const features = source(level).reverse()
    for (const kind of ['index', 'density', 'correlate'] as const) {
      const { places, choices, select } = await communityData(local(features), kind, level)
      const c = mapColours(kind, places)
      const rows = snapshot.data[level][kind]
      expect(places.filter((p) => p.facts?.lab?.value != null)).toHaveLength(rows.length)
      const ids = features.map((f) => String(f.properties![regions[level].id]))
      for (const row of rows) {
        const i = ids.indexOf(row[0])
        expect(c.keys[i].color).toBe(row.at(-1))
        expect(places[i].facts!.lab!.value).toBe(row[1] * (kind === 'density' ? 1000 : 1))
        // The opening Y is a share, shown in percent.
        if (kind === 'correlate') expect(places[i].facts!.lab!.y).toBe(Number(row[2]) * 100)
      }
      if (kind === 'index' && level === 'da') expect(c.bins.find((k) => k.noData)?.count).toBe(20)
      if (level === 'communityPolygon') {
        expect(choices).toHaveLength(4)
        expect(select!(1).places[0].facts?.community).toBeDefined()
      }
    }
  })
  it('rejects an incompatible boundary before reading data', async () => {
    await expect(readDataset('census', new AbortController().signal, 'chsa')).rejects.toThrow('No measurements')
  })
  it.skipIf(process.env.PGMAPS_LIVE_MAPS !== '1')(
    'joins live regional datasets and resolves every reference source',
    async () => {
      for (const id of ['canue', 'census', 'index', 'density', 'correlate'] as const) {
        for (const level of areaLevels(id)!) {
          const { places } = await readDataset(id, AbortSignal.timeout(45000), level)
          const c = mapColours(id, places, defaultChoice(id, places))
          const count = c.keys.filter((k) => !k.noData).length
          console.log(id, level, count, places.length)
          expect(count, id + '/' + level).toBeGreaterThan(0)
          if (id === 'canue' && level === 'chsa') expect(count).toBe(229)
          if (id === 'census') expect(count).toBe(places.length)
        }
      }
      for (const level of referenceLevels) {
        const features = await reader(AbortSignal.timeout(45000)).geo(regions[level].file)
        expect(referencePlaces(features, level).length, level).toBeGreaterThan(0)
      }
    },
    240000,
  )
})
it('follows long chapters in both directions and ignores accidental swipes', () => {
  const boxes = [{ top: 0, bottom: 500 }, undefined, { top: 510, bottom: 800 }]
  expect([0, 429, 450, 620, 22].map((y) => readingChapter(boxes, y, 200))).toEqual([0, 0, 2, 2, 0])
  expect(readingChapter([], 0, 300)).toBe(-1)
  expect([
    chapterSwipe(-86, 12),
    chapterSwipe(64, 6),
    chapterSwipe(28, 0),
    chapterSwipe(55, 50),
    chapterSwipe(2, 150),
  ]).toEqual([1, -1, 0, 0, 0])
})
