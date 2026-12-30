import { FIRE_PERIMETERS_VECTOR_URL, getActiveFiresVectorUrl } from '@/maps/aqmap/lib/aqMapConstants'
import {
  DAY,
  features,
  latest,
  number,
  officialLink,
  quantity,
  text,
  timestamp,
  utc,
  type HazardFeed,
  type HazardRecord,
  type Props,
  type Shape,
} from './records'
import { arcFeatures, readJson } from './transport'

const BCWS = 'https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services'
const HMS =
  'https://services2.arcgis.com/C8EMgrsFcRFL6LrL/arcgis/rest/services/NOAA_Satellite_Fire_Detections_(v1)/FeatureServer/0'

export function fireRecord({ geometry, properties: p }: GeoJSON.Feature<Shape, Props>, bc: boolean): HazardRecord[] {
  const point = geometry.type === 'Point'
  if (!point && geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') return []
  const id = text(p.FIRE_NUMBER ?? p.agency_fire_id ?? p.national_fire_id)
  const size = number(p.CURRENT_SIZE ?? p.FIRE_SIZE_HECTARES ?? p.fire_size)
  const status = text(p.FIRE_STATUS ?? p.stage_of_control_status)
  if (status.toLowerCase() === 'out') return []
  const from = timestamp(point ? (p.IGNITION_DATE ?? p.record_start) : (p.TRACK_DATE ?? p.lastdate))
  return [
    {
      geometry,
      from,
      title: [point ? 'Reported fire' : 'Fire perimeter', id].filter(Boolean).join(' · '),
      subtitle: text(p.GEOGRAPHIC_DESCRIPTION ?? p.agency_code),
      color: point ? '#ff8848' : '#ef604a',
      radius: (size ?? 0) >= 1000 ? 8 : (size ?? 0) >= 100 ? 6 : 4,
      rows: [
        ['Status', status],
        ['Reported area', quantity(size, 'ha', 2)],
        ['Cause', text(p.FIRE_CAUSE ?? p.national_fire_cause)],
        [point ? (bc ? 'Ignition' : 'Recorded') : 'Mapped', utc(from)],
        ['Status date', utc(timestamp(p.status_date ?? p.situation_report_date))],
        ['Boundary source', text(p.SOURCE)],
        ['Hotspots', number(p.hcount)],
      ],
      url: officialLink(p.FIRE_URL, 'gov.bc.ca') ?? (bc ? 'https://wildfiresituation.nrs.gov.bc.ca/' : undefined),
      note: point
        ? 'Location and size are estimates. Check local authorities for evacuation information.'
        : bc
          ? 'Mapped boundary at the date shown. Conditions may have changed.'
          : 'Seasonal burn area inferred from satellite hotspots. The fire may be inactive.',
    },
  ]
}

export async function fires(perimeter: boolean, signal: AbortSignal): Promise<HazardFeed> {
  try {
    // Same provincial/territorial and Parks Canada reports used in AQMap.
    const { json, modified } = await readJson(
      perimeter ? FIRE_PERIMETERS_VECTOR_URL : getActiveFiresVectorUrl(),
      signal,
      8500,
    )
    const records = features(json).flatMap((f) => fireRecord(f, false))
    return {
      records,
      source: 'NRCan CWFIS',
      asOf:
        modified ??
        latest(
          records.map((r) => r.from),
          Date.now(),
        ),
      note: perimeter ? 'Canada · seasonal estimates' : 'Canada · reports from the past 24 h',
    }
  } catch {
    signal.throwIfAborted()
    const layer = perimeter ? 'BCWS_FirePerimeters_PublicView' : 'BCWS_ActiveFires_PublicView'
    const { items, modified, partial } = await arcFeatures(`${BCWS}/${layer}/FeatureServer/0`, signal, {
      where: "FIRE_STATUS <> 'Out'",
    })
    return {
      records: items.flatMap((f) => fireRecord(f, true)),
      source: 'BC Wildfire Service',
      asOf: modified ?? Date.now(),
      partial,
      note: 'BC only · national feed unavailable',
    }
  }
}

/** NOAA encodes UTC as YYYYDDD (one-based day of year) and HHMM. */
export function detectionTime(day: unknown, clock: unknown): number | undefined {
  const yday = String(day)
  const hm = String(clock).padStart(4, '0')
  if (!/^\d{7}$/.test(yday) || !/^\d{4}$/.test(hm)) return undefined
  const year = Number(yday.slice(0, 4))
  const hour = Number(hm.slice(0, 2)),
    minute = Number(hm.slice(2))
  const date = Date.UTC(year, 0, Number(yday.slice(4)), hour, minute)
  if (hour >= 24 || minute >= 60 || new Date(date).getUTCFullYear() !== year) return undefined
  return date
}

export async function hotspots(signal: AbortSignal): Promise<HazardFeed> {
  const { items, modified, partial } = await arcFeatures(HMS, signal, { orderByFields: 'FID ASC' })
  const records: HazardRecord[] = []
  for (const { geometry, properties: p } of items) {
    if (geometry.type !== 'Point') continue
    const from = detectionTime(p.YearDay, p.Time)
    if (from === undefined) continue
    const frp = number(p.FRP)
    records.push({
      geometry,
      from,
      until: from + DAY,
      title: 'Satellite heat detection',
      subtitle: utc(from),
      color: '#ffbf47',
      radius: 2.8,
      rows: [
        ['Satellite', text(p.Satellite)],
        ['Method', text(p.Method)],
        ['Radiative power', frp !== undefined && frp >= 0 ? quantity(frp, 'MW') : undefined],
      ],
      note: 'Possible biomass burning, including managed fires. Repeat detections can belong to one fire.',
    })
  }
  return {
    records,
    source: 'NOAA HMS',
    asOf:
      modified ??
      latest(
        records.map((r) => r.from),
        Date.now(),
      ),
    partial,
  }
}
