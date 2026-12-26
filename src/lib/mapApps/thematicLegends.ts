import { ICBC_CRASH_TYPE_LEGEND } from '../../maps/pgdata/icbcData'
import { WINTER_RANGE_SPECIES, WINTER_RANGE_FALLBACK } from './wildlifeLegend'
import { WALKABILITY_MI_BANDS } from '../../maps/pgdata/walkabilityMiBands'
import { SURFACE_SCALE } from '../../maps/pgdata/surfaceTemperature'
import { heatLayers } from './heatLegend'
import {
  parcels,
  boundaryLabel,
  sectionedLegend,
  type LegendEntry,
  type LegendSection,
  type LegendSize,
} from './legend'

export const parcelKey = {
  title: 'ParcelMap',
  subtitle: boundaryLabel('parcelmap'),
  bins: [parcels.candidate, parcels.selected],
  ends: undefined,
}

export const mobilityKey = {
  title: 'Mobility Index',
  subtitle: '30 m grid',
  bins: WALKABILITY_MI_BANDS.map(({ color, label }) => ({ color, label, symbol: 'area' as const })),
  ends: undefined,
}

export const crashTypes: LegendSection = {
  title: 'Crash types',
  columns: 2,
  entries: ICBC_CRASH_TYPE_LEGEND.map(({ label, color }) => ({ label, color, symbol: 'point' })),
}

/** A crash location's mark grows with its crashes, from 8 to 28 pixels across (`getIcbcMarkerSize`). */
export const crashSizes: LegendSize = { minLabel: 'Small', maxLabel: 'High', sizes: [8, 16, 28] }

export { densityScale, type DensityMetric } from './densityLegend'

export const winterRangeKey: LegendSection = {
  title: 'Ungulate winter range',
  entries: [...WINTER_RANGE_SPECIES, WINTER_RANGE_FALLBACK].map(({ label, color }) => ({
    label,
    color,
    symbol: 'area',
  })),
}

export function heatLegend(
  temperature: boolean,
  subtitle = '',
  entries: readonly LegendEntry[] = heatLayers.map((item) => ({
    ...item,
    layer: item.id,
    symbol: item.id === 'forests' ? 'area' : 'point',
  })),
) {
  return sectionedLegend(
    'Heat & Shade',
    [
      { title: 'Map layers', entries },
      {
        title: 'Surface temperature',
        columns: 2,
        entries: temperature ? SURFACE_SCALE.map(({ c, color }) => ({ label: c + ' °C', color, symbol: 'area' })) : [],
      },
    ],
    subtitle,
  )
}
