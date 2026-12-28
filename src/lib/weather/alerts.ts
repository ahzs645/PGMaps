/**
 * ECCC's public weather alerts (warnings, watches, advisories, statements) from MSC's OGC API
 * (`weather-alerts`, https://api.weather.gc.ca), with the polygons ECCC issues. Checked
 * 14 December 2026. Data under the Open Government Licence – Canada.
 *
 * DOM-free: the page fetches, this builds the request and reads the answer.
 */

export const ALERTS_API = 'https://api.weather.gc.ca/collections/weather-alerts/items'

/** BC, Yukon and Alberta: all 230 alerts nationwide with their polygons took minutes to arrive. */
export const WEST_BBOX: readonly [number, number, number, number] = [-141, 48, -110, 70]

/** Read again this often: ECCC updates alerts as it issues them. */
export const ALERTS_REFRESH_MS = 5 * 60_000

/** The fields the page shows; the rest (the French text, ids) are not asked for. */
const ALERT_FIELDS = [
  'alert_type',
  'alert_name_en',
  'alert_short_name_en',
  'alert_text_en',
  'risk_colour_en',
  'impact_en',
  'confidence_en',
  'feature_name_en',
  'province',
  'status_en',
  'publication_datetime',
  'expiration_datetime',
  'event_end_datetime',
  'feature_id',
]

export function alertsUrl(bbox: readonly [number, number, number, number] = WEST_BBOX, limit = 1000): string {
  return `${ALERTS_API}?f=json&lang=en&limit=${limit}&bbox=${bbox.join(',')}&properties=${ALERT_FIELDS.join(',')}`
}

export type AlertType = 'warning' | 'watch' | 'advisory' | 'statement' | 'other'

export interface WeatherAlert {
  /** Unique within one answer: the same alert covers several areas, one feature each. */
  id: string
  type: AlertType
  name: string
  shortName: string
  text: string
  /** ECCC's colour-coded risk: yellow, orange or red. */
  risk: 'yellow' | 'orange' | 'red' | null
  impact: string | null
  confidence: string | null
  area: string
  province: string
  status: string
  published: string | null
  expires: string | null
  eventEnds: string | null
}

/** Warnings above watches above advisories above statements: the map draws the more serious on top. */
export const ALERT_TYPE_RANK: Record<AlertType, number> = { warning: 4, watch: 3, advisory: 2, statement: 1, other: 0 }

export const ALERT_TYPE_LABEL: Record<AlertType, string> = {
  warning: 'Warning',
  watch: 'Watch',
  advisory: 'Advisory',
  statement: 'Statement',
  other: 'Other',
}

/** ECCC's risk colours as the map draws them; an alert with none is grey. */
export const RISK_COLOURS = { yellow: '#facc15', orange: '#f97316', red: '#dc2626', none: '#64748b' } as const

export const alertColour = (alert: Pick<WeatherAlert, 'risk'>) => RISK_COLOURS[alert.risk ?? 'none']

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const optional = (value: unknown) => text(value) || null

function alertType(value: unknown): AlertType {
  const type = text(value).toLowerCase()
  return type === 'warning' || type === 'watch' || type === 'advisory' || type === 'statement' ? type : 'other'
}

function risk(value: unknown): WeatherAlert['risk'] {
  const colour = text(value).toLowerCase()
  return colour === 'yellow' || colour === 'orange' || colour === 'red' ? colour : null
}

type AlertGeometry = GeoJSON.Polygon | GeoJSON.MultiPolygon

/**
 * The answer as features the map draws, each with its alert flattened into its properties (with
 * `rank` and `colour` for paint), the most serious last so it is drawn on top. Features with no
 * polygon are left out: there is nothing to draw.
 */
export function readAlerts(
  answer: unknown,
): GeoJSON.FeatureCollection<AlertGeometry, WeatherAlert & { rank: number; colour: string }> {
  const features = (answer as { features?: unknown })?.features
  if (!Array.isArray(features)) throw new Error('The alerts answer has no features.')
  const read: GeoJSON.Feature<AlertGeometry, WeatherAlert & { rank: number; colour: string }>[] = []
  features.forEach(
    (feature: { id?: unknown; geometry?: { type?: string }; properties?: Record<string, unknown> }, index) => {
      const geometry = feature?.geometry
      if (!geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) return
      const p = feature.properties ?? {}
      const alert: WeatherAlert = {
        id: `${text(feature.id) || text(p.feature_id) || 'alert'}-${index}`,
        type: alertType(p.alert_type),
        name: text(p.alert_name_en) || 'Weather alert',
        shortName: text(p.alert_short_name_en) || text(p.alert_name_en) || 'Alert',
        text: text(p.alert_text_en),
        risk: risk(p.risk_colour_en),
        impact: optional(p.impact_en),
        confidence: optional(p.confidence_en),
        area: text(p.feature_name_en),
        province: text(p.province),
        status: text(p.status_en),
        published: optional(p.publication_datetime),
        expires: optional(p.expiration_datetime),
        eventEnds: optional(p.event_end_datetime),
      }
      read.push({
        type: 'Feature',
        id: index,
        geometry: geometry as AlertGeometry,
        properties: { ...alert, rank: ALERT_TYPE_RANK[alert.type], colour: alertColour(alert) },
      })
    },
  )
  read.sort((a, b) => a.properties.rank - b.properties.rank)
  return { type: 'FeatureCollection', features: read }
}

/** One row per alert, not per area: the same alert issued for several areas, as a list shows it. */
export function groupAlerts<T extends WeatherAlert>(alerts: readonly T[]): { alert: T; areas: string[] }[] {
  const groups = new Map<string, { alert: T; areas: string[] }>()
  for (const alert of alerts) {
    const key = `${alert.type}|${alert.name}|${alert.text}`
    const group = groups.get(key)
    if (group) {
      if (alert.area && !group.areas.includes(alert.area)) group.areas.push(alert.area)
    } else groups.set(key, { alert, areas: alert.area ? [alert.area] : [] })
  }
  return [...groups.values()].sort(
    (a, b) => ALERT_TYPE_RANK[b.alert.type] - ALERT_TYPE_RANK[a.alert.type] || a.alert.name.localeCompare(b.alert.name),
  )
}
