import { describe, expect, it } from 'vitest'
import { MAP_STYLES, PG_CENTER, PG_DEFAULT_ZOOM } from '@/components/ui/map-styles'
import { EXPLORER_DATASETS } from '@/maps/explorer/constants'
import { DEFAULT_ACTIVE_DATASET_IDS } from '@/maps/explorer/hooks/useExplorerFilters'
import { cityView, streetStyles } from './controls'
import { explorerLayers } from './explorer'
import { mapColours } from './colours'
import { HAZARD_RATINGS, HAZARD_BAND_COLORS, getHazardBandIndex } from './foodBands'
import { DROUGHT_LEVELS, selectBasinReport } from '@/maps/drought/constants'
import type { Place } from './places'

describe('map presentation across clients', () => {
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
