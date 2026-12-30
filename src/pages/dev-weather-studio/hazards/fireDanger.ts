import { FIRE_DANGER_LEGEND_BANDS } from '@/maps/aqmap/lib/fireDangerGrid'
import { number, text, type HazardFeed, type HazardRecord } from './records'
import { arcFeatures } from './transport'

const LAYER =
  'https://services.arcgis.com/wjcPoefzjpzCgffS/arcgis/rest/services/Active_Fire_Danger_Map_of_Canada/FeatureServer/0'
export const CWFIS_URL = 'https://cwfis.cfs.nrcan.gc.ca'
export const CWFIS_CITATION =
  'Canadian Forest Service. 2022. Canadian Wildland Fire Information System (CWFIS), Natural Resources Canada, Canadian Forest Service, Northern Forestry Centre, Edmonton, Alberta.'

/** Updated is an Esri relay wall clock without a time zone. Check its
 * calendar date but never convert the string to a weather observation. */
function relayDate(updated: string) {
  if (!/^\d{4}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(updated)) return
  const day = updated.slice(0, 10)
  const parsed = new Date(day)
  if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day) return day
}

export async function fireDanger(signal: AbortSignal): Promise<HazardFeed> {
  const { items, partial } = await arcFeatures(LAYER, signal, {
    outFields: 'FID,GRIDCODE,Updated',
    returnGeometry: 'true',
    maxAllowableOffset: '0.01',
    geometryPrecision: '4',
    orderByFields: 'FID ASC',
  })
  const records: HazardRecord[] = []
  let date: string | undefined
  for (const { geometry, properties } of items) {
    if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') continue
    const code = number(properties.GRIDCODE)
    const band = code === undefined ? undefined : FIRE_DANGER_LEGEND_BANDS[code]
    const updated = text(properties.Updated)
    const day = relayDate(updated)
    if (!band || !day) continue
    if (date && day !== date) throw new Error('Mixed fire danger snapshot dates')
    date = day
    records.push({
      geometry,
      title: band.label + ' fire danger',
      color: band.color,
      subtitle: 'Canadian fire danger snapshot',
      rows: [
        ['Relay update', updated],
        ['Time zone', 'Unspecified'],
        ['CWFIS issue time', 'Unknown'],
      ],
      note: 'Relative fire potential varies by province and territory. Check local authorities for current conditions.',
      url: CWFIS_URL,
    })
  }
  if (!date) throw new Error('No dated fire danger polygons')
  return {
    records,
    source: 'Fire danger snapshot · Esri Canada relay ' + date,
    // Internal read time only. The scene and its exports use the relay date.
    asOf: Date.now(),
    note: 'Relay snapshot · ' + date + '. Fixed across the timeline. CWFIS issue time unknown.',
    partial: partial || records.length !== items.length,
  }
}
