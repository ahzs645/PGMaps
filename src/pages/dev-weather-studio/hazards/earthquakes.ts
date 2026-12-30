import {
  features,
  number,
  officialLink,
  quantity,
  text,
  timestamp,
  utc,
  type HazardFeed,
  type HazardRecord,
  type Props,
} from './records'
import { readJson } from './transport'

export const USGS_URL = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson'

export interface Earthquake extends HazardRecord {
  eventId: string
  geometry: GeoJSON.Point
  from: number
  magnitude: number
}

export function isEarthquake(record: HazardRecord): record is Earthquake {
  return (
    !!record.eventId && record.magnitude !== undefined && record.from !== undefined && record.geometry.type === 'Point'
  )
}

/** Gutenberg–Richter educational magnitude-to-energy approximation. Never a shaking forecast. */
export function approximateEnergy(magnitude: number) {
  return Math.pow(10, 1.5 * magnitude + 4.8)
}

export function energyLabel(magnitude: number) {
  const energy = approximateEnergy(magnitude)
  const units = ['J', 'kJ', 'MJ', 'GJ', 'TJ', 'PJ', 'EJ']
  const index = Math.min(units.length - 1, Math.max(0, Math.floor(Math.log10(energy) / 3)))
  return '≈ ' + quantity(Number((energy / 1000 ** index).toPrecision(2)), units[index])
}

export const DEPTH_SCALE = [
  { label: 'Under 70 km', color: '#ff9c86' },
  { label: '70–300 km', color: '#f697cb' },
  { label: 'Over 300 km', color: '#a99aff' },
] as const

function intensity(value: unknown, scale = 'MMI') {
  const mmi = number(value)
  // USGS sometimes sends zero for an offshore event without a populated
  // on-land ShakeMap peak. Modified Mercalli intensity begins at I.
  return mmi !== undefined && mmi >= 1 && mmi <= 12 ? quantity(mmi, scale) : undefined
}

export function readEarthquakes(data: Props, now: number): HazardFeed {
  const asOf = timestamp((data.metadata as Props)?.generated) ?? now
  const records: HazardRecord[] = []
  for (const { id, geometry, properties: p } of features(data)) {
    if (geometry.type !== 'Point' || (text(p.type) && p.type !== 'earthquake')) continue
    const from = timestamp(p.time)
    const magnitude = number(p.mag)
    if (from === undefined || magnitude === undefined || magnitude < 2.5 || magnitude > 10) continue
    const depth = number(geometry.coordinates[2])
    const depthGroup = depth === undefined ? null : DEPTH_SCALE[depth < 70 ? 0 : depth <= 300 ? 1 : 2]
    records.push({
      geometry,
      eventId: text(id) || [from, geometry.coordinates[0], geometry.coordinates[1]].join('/'),
      eventVersion: timestamp(p.updated),
      hasShakeMap: text(p.types).split(',').includes('shakemap') || intensity(p.mmi) !== undefined,
      from,
      magnitude,
      depth,
      title: `M${magnitude.toFixed(1)} · ${text(p.place) || 'Earthquake'}`,
      subtitle: utc(from),
      color: depthGroup?.color ?? '#cbd5e1',
      radius: 3 + 1.6 * (magnitude - 2.5),
      label: magnitude >= 5 ? `M${magnitude.toFixed(1)}` : undefined,
      rows: [
        ['Magnitude', [String(magnitude), text(p.magType)].filter(Boolean).join(' ')],
        ['Depth', quantity(depth, 'km', 2)],
        ['Estimated energy', energyLabel(magnitude)],
        ['Felt reports', number(p.felt)],
        ['Reported intensity', intensity(p.cdi, 'CDI')],
        ['ShakeMap peak', intensity(p.mmi)],
        ['PAGER impact', text(p.alert)],
        ['Review', text(p.status)],
        ['Updated', utc(timestamp(p.updated))],
      ],
      note:
        p.tsunami === 1
          ? 'USGS links a tsunami product. Check the official bulletin for its current status.'
          : undefined,
      url: officialLink(p.url, 'usgs.gov'),
    })
  }
  return { records: records.sort((a, b) => a.magnitude! - b.magnitude!), asOf, source: 'USGS' }
}

export async function earthquakes(signal: AbortSignal) {
  const { json } = await readJson(USGS_URL, signal)
  return readEarthquakes(json, Date.now())
}
