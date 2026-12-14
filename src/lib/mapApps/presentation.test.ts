import { describe, expect, it } from 'vitest'
import { VALUE_STOPS } from '@/maps/bcassessment/constants'
import { stopColor } from '@/lib/valueBands'
import { heatLayers } from './heatLegend'
import { routeColor, routeSortValue, stopCategory, transitStops } from './transitLegend'
import { boundaryLabel, geometrySymbol } from './legend'
import { getChoroplethColor, MAP_STYLES, PG_CENTER, PG_DEFAULT_ZOOM } from '@/components/ui/map-styles'
import { EXPLORER_DATASETS } from '@/maps/explorer/constants'
import { DEFAULT_ACTIVE_DATASET_IDS } from '@/maps/explorer/hooks/useExplorerFilters'
import { cityView, streetStyles } from './controls'
import { explorerLayers } from './explorer'
import { openingViews } from './defaults'
import { parseCanueBoundaryLevel } from '@/maps/pgdata/canue/boundaries'
import { SCORE_BUILDER_EXAMPLES } from '@/maps/scorebuilder/constants/examples'
import { defaultChoice, mapColours } from './colours'
import { HAZARD_RATINGS, HAZARD_BAND_COLORS, getHazardBandIndex } from './foodBands'
import { DROUGHT_LEVELS, selectBasinReport } from '@/maps/drought/constants'
import type { Place } from './places'

describe('map presentation across clients', () => {
  it('opens on the same geography and calculated measurement as web', () => {
    expect(parseCanueBoundaryLevel(null)).toBe(openingViews.canue.level)
    const { recipe, index, level } = openingViews.labs
    expect(SCORE_BUILDER_EXAMPLES[0]).toMatchObject({ key: recipe, label: index, boundaryLevel: level })
    const density = [0, 19, 20, 39, 40, 59, 60, 79, 80, 100]
    const places = density.map((n) => ({
      title: String(n),
      detail: [],
      layer: 'Areas',
      facts: { census: [null, null, null, n] },
    }))
    const c = mapColours('census', places, defaultChoice('census', places))
    expect(c.keys.map((k) => k.color)).toEqual(density.map((n) => getChoroplethColor(n, 0, 100)))
  })
  it('keeps the legend and the two renderers’ hazard wedge order aligned', () => {
    const bands = mapColours('food', [], { kind: 'hazard' }).bins
    expect(bands.map((b) => b.label)).toEqual(HAZARD_RATINGS)
    expect(HAZARD_BAND_COLORS[getHazardBandIndex('High')]).toBe('#ef4444')
    expect(HAZARD_BAND_COLORS[getHazardBandIndex('Unknown')]).toBe('#6b7280')
    expect(HAZARD_RATINGS.map(getHazardBandIndex)).toEqual([0, 1, 2, 3])
  })
  it('uses the same annual basin maximum and palette and resolves equal levels by the last report', () => {
    const reports = [
      { level: null, end: 4 },
      { level: 3, end: 2 },
      { level: 3, end: 3 },
      { level: 0, end: 5 },
    ]
    const web = selectBasinReport(
      reports,
      (r) => r.level,
      (r) => r.end,
    )
    expect(web).toBe(reports[2])
    const place: Place = {
      title: 'Test basin',
      layer: 'Basins',
      detail: [],
      facts: { drought: reports.map((r) => ['2025-01-0' + r.end, r.level]) },
    }
    const phone = mapColours('drought', [place], { kind: 'drought', date: '2025-01-05', annual: true })
    expect(phone.measurement?.(place)).toBe(web?.level)
    expect(phone.paint).toBe(DROUGHT_LEVELS[3].color)
    expect(phone.bins.filter((b) => !b.noData).map((b) => b.color)).toEqual(DROUGHT_LEVELS.map((b) => b.color))
  })
  it('keeps boundary, route, and stop symbols distinct and colours stable under search', () => {
    const trail: Place = {
      title: 'Trail',
      layer: 'Trails',
      detail: [],
      legendLabel: 'Walking Trail',
      color: '#ef4444',
      geometry: { type: 'LineString', coordinates: [] },
    }
    const park: Place = {
      title: 'Field',
      layer: 'Parks',
      detail: [],
      legendLabel: 'Athletic',
      color: '#059669',
      geometry: { type: 'Polygon', coordinates: [] },
    }
    const parks = mapColours('parks', [park, trail, trail])
    expect(parks.bins.map((b) => [b.label, b.count, b.symbol])).toEqual([
      ['Athletic', 1, 'area'],
      ['Walking Trail', 2, 'line'],
    ])
    expect(geometrySymbol('MultiPolygon')).toBe('area')
    expect(boundaryLabel('canue')).toBe('Community health service areas')
    expect(boundaryLabel('census')).toBe('Dissemination areas')
    expect(boundaryLabel('canue', 'da')).toBe(boundaryLabel('census'))
    const bus = transitStops[stopCategory({ hasShelter: true, accessible: true })]
    expect(bus).toBe(transitStops.shelter)
    const stops: Place = {
      ...park,
      layer: 'Stops',
      legendLabel: bus.label,
      color: bus.color,
      geometry: { type: 'Point', coordinates: [0, 0] },
    }
    const route: Place = {
      ...trail,
      layer: 'Routes',
      legendLabel: '1 Main',
      legendOrder: routeSortValue('1'),
      color: routeColor('1', '#999999'),
    }
    const transit = mapColours('transit', [stops, route])
    expect(transit.bins.map((b) => [b.label, b.symbol])).toEqual([
      ['1 Main', 'line'],
      [bus.label, 'point'],
    ])
    expect(transit.keys[1].color).toBe('#005A9C')
    expect(mapColours('transit', [stops]).keys[0].color).toBe(bus.color)
    for (const [i, layer] of ['Trees', 'Forest', 'Facilities'].entries()) {
      expect(mapColours('heatShade', [{ ...park, layer }]).bins[0]).toMatchObject(heatLayers[i])
    }
  })
  it('uses the assessment map’s inclusive upper stops and preserves missing and legacy parcels', () => {
    const parcel: Place = {
      title: 'Parcel',
      layer: 'Properties',
      detail: [],
      geometry: { type: 'Polygon', coordinates: [] },
    }
    const amounts = [0, 1, 100000, 100001, 2000000, 2000001, 5500000]
    const rows = amounts.map((assessed) => ({ ...parcel, facts: { assessed } }))
    const key = mapColours('assessment', [...rows, { ...parcel, facts: { assessed: null } }])
    expect(key.keys.slice(0, -1).map((k) => k.color)).toEqual(amounts.map((n) => stopColor(VALUE_STOPS, n)))
    expect(key.keys.at(-1)?.noData).toBe(true)
    expect(key.bins[1]).toMatchObject({ symbol: 'area', count: 2 })
    expect(mapColours('assessment', [parcel]).bins[0].label).toBe('Properties')
  })
  it('starts from the website street styles and city camera', () => {
    expect(streetStyles).toEqual(MAP_STYLES)
    expect([cityView.lng, cityView.lat]).toEqual(PG_CENTER)
    expect(cityView.z).toBe(PG_DEFAULT_ZOOM)
  })

  it('uses every default web Explorer colour in the phone legend and features, including older records', () => {
    expect(Object.keys(explorerLayers)).toEqual(DEFAULT_ACTIVE_DATASET_IDS)
    const rows = Object.values(explorerLayers).map(({ layer }) => ({
      layer,
      title: layer,
      detail: [],
      color: '#000000',
    }))
    const webColors = DEFAULT_ACTIVE_DATASET_IDS.map((id) => EXPLORER_DATASETS.find((d) => d.id === id)!.color)
    const phone = mapColours('explorer', rows)
    expect(phone.bins.map((b) => b.color)).toEqual(webColors)
    expect(phone.keys.map((k) => k.color)).toEqual(webColors)
    for (const [index, row] of rows.entries())
      expect(mapColours('explorer', [row]).keys[0].color).toBe(webColors[index])
  })
})
