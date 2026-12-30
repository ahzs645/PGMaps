import { ALERTS_API } from '@/lib/weather/alerts'
import { arcFeatures, readJson } from './transport'
import {
  features,
  latest,
  officialLink,
  text,
  timestamp,
  utc,
  type HazardFeed,
  type HazardRecord,
  type Props,
  type Shape,
} from './records'

const NWS = 'https://mapservices.weather.noaa.gov/eventdriven/rest/services/WWA/watch_warn_adv/MapServer'
const ECCC =
  ALERTS_API +
  '?f=json&lang=en&limit=10000&properties=' +
  'alert_type,alert_name_en,alert_text_en,risk_colour_en,impact_en,confidence_en,feature_name_en,province,status_en,publication_datetime,expiration_datetime,event_end_datetime'
const ECCC_MIRROR =
  'https://services.arcgis.com/wjcPoefzjpzCgffS/arcgis/rest/services/Environment_Canada_Live_Weather_Alerts_-_2.0/FeatureServer/0'
const MET = 'https://api.met.no/weatherapi/metalerts/2.0/current.json?lang=en'
export const MET_LICENSE = 'https://creativecommons.org/licenses/by/4.0/'

/** Zone boundaries in a continental overview are for orientation. The alert text
 * remains the authority for an exact location. Keep the official link in the card. */
const overview = { maxAllowableOffset: '0.005', geometryPrecision: '4' }
const RISK = new Map([
  ['yellow', '#facc15'],
  ['orange', '#fb923c'],
  ['red', '#ef4444'],
])

/** MET publishes the event interval as a foreign member of each feature.
 * Preserve its agency wording in the popup and omit test/cancel messages. */
export function readNorway(json: Props): HazardFeed {
  const asOf = timestamp(json.lastChange)
  if (json.lang !== 'en' || asOf === undefined) throw new Error('Missing MET Norway publication data')
  const records: HazardRecord[] = []
  let partial = false
  const items = features(json)
  if (items.length !== (json.features as unknown[]).length) partial = true
  for (const item of items) {
    const { geometry, properties: p } = item
    if (p.status !== 'Actual' || (p.type !== 'Alert' && p.type !== 'Update')) continue
    const interval = 'when' in item ? (item.when as { interval?: unknown[] } | null)?.interval : undefined
    const from = timestamp(interval?.[0]),
      until = timestamp(interval?.[1])
    const title = text(p.eventAwarenessName) || text(p.event)
    if (
      (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') ||
      !title ||
      from === undefined ||
      until === undefined ||
      from >= until
    ) {
      partial = true
      continue
    }
    const colour = text(p.riskMatrixColor)
    records.push({
      geometry,
      from,
      until,
      title,
      subtitle: [text(p.area), text(p.geographicDomain)].filter(Boolean).join(' · '),
      color: RISK.get(colour.toLowerCase()) ?? '#adc1dc',
      rows: [
        ['Risk colour', colour],
        ['Severity', text(p.severity)],
        ['Certainty', text(p.certainty)],
        ['Starts', utc(from)],
        ['Ends', utc(until)],
        ['Threshold', text(p.triggerLevel)],
      ],
      note: [text(p.description), text(p.consequences), text(p.instruction)].filter(Boolean).join('\n\n'),
      url: officialLink(p.web, 'met.no'),
    })
  }
  return { records, asOf, source: 'MET Norway · adapted · CC BY 4.0', partial }
}

/** Low-volume web use only. A simple GET identifies the site via Origin and
 * lets the browser respect Expires / Last-Modified. Do not add a custom header,
 * bypass cache validation or poll. See https://api.met.no/doc/TermsOfService. */
export async function norwegianWarnings(signal: AbortSignal) {
  return readNorway((await readJson(MET, signal)).json)
}

/** The WWA map contains a link to the exact CAP message. Fetch its text
 * only on demand. Never fetch arbitrary URLs from service properties. */
export async function usBulletin(url: string, signal: AbortSignal) {
  if (!/^https:\/\/api\.weather\.gov\/alerts\/urn:oid:[a-z0-9.-]+$/i.test(url)) throw new Error('Unknown alert')
  const { json } = await readJson(url, signal)
  const p = json.properties as Props
  if (json.id !== url || p?.status !== 'Actual' || p?.messageType === 'Cancel') throw new Error('Invalid bulletin')
  const expires = timestamp(p.expires)
  if (expires !== undefined && expires <= Date.now()) return 'This bulletin has expired. Check current NWS alerts.'
  const message = [text(p.areaDesc), text(p.description), text(p.instruction)].filter(Boolean).join('\n\n')
  if (!message) throw new Error('Missing bulletin text')
  return message
}

export function readWarning(
  { geometry, properties: p }: GeoJSON.Feature<Shape, Props>,
  canada: boolean,
): HazardRecord[] {
  if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') return []
  const title = text(p.prod_type ?? p.alert_name_en ?? p.Alert_Name_En)
  if (!title || /^(cancel|ended|expired|test)/i.test(text(p.status_en))) return []
  const from = timestamp(p.issuance ?? p.publication_datetime ?? p.Effective_Date)
  const until = timestamp(p.expiration ?? p.expiration_datetime ?? p.Expiry_Date ?? p.ends ?? p.event_end_datetime)
  const tornado = /tornado (warning|watch)/i.test(title) || p.phenom === 'TO'
  const risk = text(p.risk_colour_en ?? p.Risk_Colour)
  const warning = /warning/i.test(title) || p.sig === 'W'
  const color = canada
    ? (RISK.get(risk.toLowerCase()) ?? '#adc1dc')
    : warning
      ? tornado
        ? '#ff303e'
        : '#fb7185'
      : /watch/i.test(title)
        ? '#ffbf47'
        : '#c4b5fd'
  const area = [text(p.feature_name_en ?? p.NAME), text(p.province ?? p.PROVINCE_C)].filter(Boolean).join(', ')
  const url = officialLink(p.url ?? p.Website_URL_En, canada ? 'weather.gc.ca' : 'weather.gov')
  const bulletin = text(p.alert_text_en ?? p.Alert_Desc_En)
  return [
    {
      geometry,
      from,
      until,
      title,
      color,
      tornado,
      subtitle: canada ? area : text(p.wfo) && `NWS office ${text(p.wfo)}`,
      rows: [
        ['Type', text(p.alert_type ?? p.Alert_Type)],
        ['Risk colour', risk],
        ['Impact', text(p.impact_en ?? p.Severity)],
        ['Confidence', text(p.confidence_en)],
        ['Issued', utc(from)],
        ['Onset', utc(timestamp(p.onset))],
        ['Bulletin expires', utc(until)],
        ['Event end', utc(timestamp(p.ends ?? p.event_end_datetime))],
      ],
      url,
      bulletinUrl: !bulletin && url?.startsWith('https://api.weather.gov/alerts/urn:oid:') ? url : undefined,
      note: bulletin || 'Read the current official alert for exact boundaries and safety advice.',
    },
  ]
}

export async function canadianWarnings(signal: AbortSignal): Promise<HazardFeed> {
  try {
    const { json, modified } = await readJson(ECCC, signal, 7500)
    const items = features(json)
    return {
      source: 'ECCC',
      asOf: modified ?? Date.now(),
      records: items.flatMap((f) => readWarning(f, true)),
      partial: Number(json.numberMatched) > items.length,
    }
  } catch {
    signal.throwIfAborted()
    const { items, modified, partial } = await arcFeatures(ECCC_MIRROR, signal, overview)
    return {
      source: 'ECCC via Esri Canada',
      asOf: modified ?? Date.now(),
      records: items.flatMap((f) => readWarning(f, true)),
      partial,
      note: 'Esri Canada relay · 15 min updates',
    }
  }
}

export async function usWarnings(signal: AbortSignal): Promise<HazardFeed> {
  // Current warning polygons and zone-based watches/advisories live in separate layers.
  const pages = await Promise.allSettled([0, 1].map((index) => arcFeatures(`${NWS}/${index}`, signal, overview)))
  const valid = pages.flatMap((page) => (page.status === 'fulfilled' ? [page.value] : []))
  const items = valid.flatMap((page) => page.items)
  // The national boundary layer occasionally returns a successful, empty
  // collection during an update. Ask NWS directly for shaped CAP messages.
  // Most zone alerts omit geometry in CAP, so expose reduced coverage.
  let asOf: number | undefined
  const missingZones = pages[1].status === 'rejected' || !pages[1].value.items.length
  const fallback = missingZones || pages[0].status === 'rejected'
  if (fallback) {
    signal.throwIfAborted()
    try {
      const { json } = await readJson('https://api.weather.gov/alerts/active', signal)
      asOf = timestamp(json.updated)
      const have = new Set(items.map((f) => f.properties.cap_id))
      for (const { geometry, properties: p } of features(json)) {
        if (p.status !== 'Actual' || p.messageType === 'Cancel' || have.has(p.id)) continue
        items.push({
          type: 'Feature',
          geometry,
          properties: {
            ...p,
            prod_type: p.event,
            wfo: p.senderName,
            issuance: p.effective,
            expiration: p.expires,
            url: p['@id'],
            alert_text_en: [text(p.description), text(p.instruction)].filter(Boolean).join('\n'),
          },
        })
      }
    } catch {
      signal.throwIfAborted()
      if (!items.length) throw new Error('NWS unavailable')
    }
  }
  const records = items.flatMap((f) => readWarning(f, false))
  // Place tornado products above overlapping alerts in the map's hit order.
  records.sort((a, b) => Number(a.tornado) - Number(b.tornado))
  return {
    source: 'NOAA NWS',
    asOf:
      asOf ??
      latest(
        items.map((item) => timestamp(item.properties.idp_filedate)),
        Date.now(),
      ),
    records,
    partial: fallback || valid.some((page) => page.partial),
    note: missingZones ? 'NWS polygon alerts only' : fallback ? 'Storm polygons may be missing' : undefined,
  }
}
