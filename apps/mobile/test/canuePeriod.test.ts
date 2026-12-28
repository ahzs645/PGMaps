import { PMTiles } from 'pmtiles'
import { VectorTile } from '@mapbox/vector-tile'
import Protobuf from 'pbf'
import { readCanueGrid, CANUE_GRID_LAYER, CANUE_GRID_MIN_ZOOM } from '@/maps/pgdata/canue/grid'
import { phoneLink, readPhoneLink } from '@/lib/mapApps/links'
import { reader } from '../src/maps/source'
import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { mapColours } from '@/lib/mapApps/colours'
import { canueAggregate } from '@/lib/mapApps/boundaries'
import {
  CANUE_V2_CATALOG_URL,
  listCanueV2Selections,
  type CanueV2Catalog,
  type CanueVariableSelection,
} from '@/maps/pgdata/canueV2'
import { useCanueV2Selection } from '@/maps/pgdata/useCanueV2Selection'
import {
  canuePeriod,
  canueParams,
  gridCell,
  gridLegend,
  linkedCanue,
  type GridChoice,
  type Aggregate,
} from '../src/maps/canue'

const selected: CanueVariableSelection = {
  family: 'air-quality',
  familyLabel: 'Air Quality',
  year: 2022,
  dataset: 'aqfpm_01',
  variable: 'pm25_jan_22',
  property: 'aqfpm_01__pm25_jan_22',
  pmtilesUrl: '',
  min: 0,
  max: 100,
  count: 2,
}
const feb = { ...selected, variable: 'pm25_feb_22', property: 'aqfpm_01__pm25_feb_22' }
const file: Aggregate = {
  year: 2022,
  family: 'air-quality',
  level: 'chsa',
  rows: [1, 10].map((value, i) => ({
    boundaryId: String(i),
    values: { [selected.property]: value, [feb.property]: value * 2 },
  })),
}
it('joins by boundary ID, holds one scale across the year and never labels old data with a new period', () => {
  const view = canuePeriod(file, 'chsa', selected, [selected, feb], true)!
  const rows = file.rows
    .map(({ boundaryId }) => ({
      layer: 'Air quality',
      title: 'Area',
      detail: [],
      facts: { boundary: 'chsa' as const, geoUid: boundaryId },
    }))
    .reverse()
  const colours = mapColours('canue', rows, view)
  expect(colours.measurement?.(rows[0])).toBe(10)
  expect(view.period).toMatch(/Jan.*2022/)
  expect(view.scale!.high).toBeGreaterThan(10)
  expect(canueParams(view).get('gridMonth')).toBe('jan')
  expect(canueAggregate('chsa', selected)).toContain('bcHealth/chsa/air-quality_2022')
  expect(canuePeriod(file, 'da', selected, [], false)).toBeUndefined()
  expect(canuePeriod(file, 'chsa', { ...selected, year: 2021 }, [], false)).toBeUndefined()
  expect(canuePeriod(file, 'chsa', { ...selected, property: 'unknown' }, [], false)).toBeUndefined()
})
it.skipIf(process.env.PGMAPS_LIVE_MAPS !== '1')(
  'opens each current public CANUE family with the shared selection and a published year',
  async () => {
    const catalog = (await (await fetch(CANUE_V2_CATALOG_URL)).json()) as CanueV2Catalog
    const selections = listCanueV2Selections(catalog)
    for (const family of catalog.families) {
      const layer = family.layers.at(-1)!
      const data = (await (
        await fetch(canueAggregate('chsa', { family: family.id, year: layer.year }))
      ).json()) as Aggregate
      const item = selections.find(
        (s) =>
          s.family === family.id &&
          s.year === layer.year &&
          data.rows.some((r) => Number.isFinite(r.values[s.property])),
      )!
      const mapped = canuePeriod(data, 'chsa', item, [item], false)!
      expect(mapped.values.size).toBeGreaterThan(0)
      function Select() {
        const ui = useCanueV2Selection({ catalog, metadata: null, searchParams: canueParams(mapped) })
        return ui.selectedCanueV2Property
      }
      expect(renderToStaticMarkup(createElement(Select))).toBe(item.property)
    }
  },
  60000,
)

it('keeps cell tap values, no readings and the grid legend independent of area averages', async () => {
  const grid = canuePeriod(undefined, 'chsa', selected, [selected, feb], true, 1) as GridChoice
  const cell = gridCell(grid, {
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [] },
    properties: { [selected.property]: 0, [feb.property]: null },
  })
  expect(cell.detail).toEqual(['January 2022 · 0 µg/m³', 'February 2022 · No reading'])
  const reversed = canuePeriod(undefined, 'chsa', feb, [feb, selected], true, 1) as GridChoice
  const chronological = gridCell(reversed, {
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [] },
    properties: { [selected.property]: 0, [feb.property]: null },
  })
  expect(chronological.detail).toEqual(cell.detail)
  expect(chronological.layer).toContain('February 2022')
  expect(gridLegend(grid).bins.map((b) => b.label)).toEqual(['0', '50', '100'])
  expect(grid.values.size).toBe(0)
  const params = canueParams(grid)
  params.set('url', 'https://invalid.example/other.pmtiles')
  params.set('localId', 'unrelated')
  const destination = readPhoneLink(phoneLink({ id: 'canue', selection: params.toString() }))!
  const roundtrip = new URLSearchParams(destination.selection)
  expect(readCanueGrid(roundtrip)).toBe(true)
  expect(roundtrip.has('url')).toBe(false)
  expect(roundtrip.has('localId')).toBe(false)
  const readerForLink = {
    ...reader(new AbortController().signal),
    json: async <T>(url: string) => {
      if (url !== CANUE_V2_CATALOG_URL) throw Error('No area data')
      return {
        gridKm: 1,
        families: [
          {
            id: 'air-quality',
            layers: [{ year: 2022, pmtiles: { url: 'https://example.org/2022.pmtiles' }, variables: [selected, feb] }],
          },
        ],
      } as T
    },
  }
  const opened = await linkedCanue(readerForLink, roundtrip, 'chsa')
  expect(opened?.grid?.selection.pmtilesUrl).toBe('https://example.org/2022.pmtiles')
  expect(opened?.grid?.months.map((item) => item.property)).toEqual([selected.property, feb.property])
  roundtrip.set('property', 'unknown')
  expect(await linkedCanue(readerForLink, roundtrip, 'chsa')).toBeUndefined()
})

it.skipIf(process.env.PGMAPS_LIVE_MAPS !== '1')(
  'reads a live Prince George PMTiles polygon and its monthly observations',
  async () => {
    const catalog = (await (await fetch(CANUE_V2_CATALOG_URL)).json()) as CanueV2Catalog
    const sels = listCanueV2Selections(catalog).filter(
      (p) => p.family === 'air-quality' && p.year === 2023 && p.property.startsWith('aqfpm_01__pm25_'),
    )
    const jan = sels.find((p) => p.property === 'aqfpm_01__pm25_jan_23')!
    const grid = canuePeriod(undefined, 'chsa', jan, sels, false, catalog.gridKm) as GridChoice
    const source = new PMTiles(jan.pmtilesUrl)
    const { minZoom } = await source.getHeader()
    expect(minZoom).toBe(CANUE_GRID_MIN_ZOOM)
    const tile = await source.getZxy(12, 651, 1316)
    const cells = new VectorTile(new Protobuf(new Uint8Array(tile!.data))).layers[CANUE_GRID_LAYER]
    expect(cells.length).toBeGreaterThan(0)
    const feature = cells.feature(0).toGeoJSON(651, 1316, 12)
    const result = gridCell(grid, feature)
    expect(result.geometry?.type).toMatch(/Polygon/)
    expect(result.detail[0]).toMatch(/Jan.*2023 · [0-9.]+ µg\/m³/)
    expect(result.detail.length).toBeGreaterThanOrEqual(12)
  },
  30000,
)
