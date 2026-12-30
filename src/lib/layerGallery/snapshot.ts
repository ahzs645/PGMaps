import type { ExpressionSpecification } from 'maplibre-gl'
import type { SnapshotAccess } from './types'
import type { LegendRow } from './wms'

/** Display bands from the highest voltage on each OSM way. Keep all reported volts for identify. */
const VOLTAGE = [
  ['500000', '500 kV or above', '#bc2769'],
  ['230000', '230 to <500 kV', '#d44820'],
  ['138000', '138 to <230 kV', '#8952c5'],
  ['69000', '69 to <138 kV', '#1265c5'],
  ['low', 'Below 69 kV', '#00867a'],
] as const

export function snapshotColor(access: SnapshotAccess): string | ExpressionSpecification {
  if (!access.palette) return access.color
  const [[highest, , first], ...rest] = VOLTAGE
  return ['match', ['get', 'BAND'], highest, first, ...rest.flatMap(([key, , color]) => [key, color]), access.color]
}

export function snapshotLegend(access: SnapshotAccess, label: string): LegendRow[] {
  if (access.palette)
    return [
      ...VOLTAGE.map(([, label, stroke]) => ({ label, swatch: { kind: 'line' as const, stroke, width: 3 } })),
      { label: 'Unknown voltage', swatch: { kind: 'line', stroke: access.color, width: 3 } },
    ]
  if (access.geometry === 'line') return [{ label, swatch: { kind: 'line', stroke: access.color, width: 3 } }]
  return [{ label, swatch: { kind: access.geometry === 'polygon' ? 'area' : 'point', fill: access.color } }]
}
