/**
 * Avalanche Canada's public forecast API (`https://avcan-services-api.prod.avalanche.ca`, documented at
 * https://avalanche.ca/api-docs): forecast areas, their danger ratings, and the forecast products behind
 * them. Pure parsing and formatting here; the network lives in `api.ts`. No DOM access.
 */

export const AVALANCHE_CANADA_API = 'https://avcan-services-api.prod.avalanche.ca'

/** The public forecast API is English only here, like the page. */
export const FORECAST_LANGUAGE = 'en'

const base = AVALANCHE_CANADA_API + '/forecasts/' + FORECAST_LANGUAGE
export const forecastUrls = {
  areas: base + '/areas',
  metadata: base + '/metadata',
  products: base + '/products',
  product: (id: string) => base + '/products/' + encodeURIComponent(id),
  point: (lng: number, lat: number) =>
    base + '/products/point?lat=' + encodeURIComponent(lat) + '&long=' + encodeURIComponent(lng),
}

export type DangerValue = 'low' | 'moderate' | 'considerable' | 'high' | 'extreme' | 'norating' | 'earlyseason'

/** Danger is coloured by its level, so the map, the legend and the forecast card always agree. */
export const DANGER_RATING_COLOURS: Readonly<Record<string, string>> = Object.freeze({
  low: '#2f9e44',
  moderate: '#e6b800',
  considerable: '#ed7d1e',
  high: '#d92d20',
  extreme: '#1d1d1f',
  norating: '#98a2b3',
  earlyseason: '#0072c6',
})

/** The danger scale as the legend lists it, in order. */
export const DANGER_LEGEND: readonly { value: DangerValue; label: string; colour: string }[] = [
  { value: 'low', label: '1 - Low', colour: DANGER_RATING_COLOURS.low },
  { value: 'moderate', label: '2 - Moderate', colour: DANGER_RATING_COLOURS.moderate },
  { value: 'considerable', label: '3 - Considerable', colour: DANGER_RATING_COLOURS.considerable },
  { value: 'high', label: '4 - High', colour: DANGER_RATING_COLOURS.high },
  { value: 'extreme', label: '5 - Extreme', colour: DANGER_RATING_COLOURS.extreme },
  { value: 'norating', label: 'No rating', colour: DANGER_RATING_COLOURS.norating },
  { value: 'earlyseason', label: 'Early season', colour: DANGER_RATING_COLOURS.earlyseason },
]

const DANGER_LABELS: Readonly<Record<string, string>> = Object.freeze({
  low: '1 - Low',
  moderate: '2 - Moderate',
  considerable: '3 - Considerable',
  high: '4 - High',
  extreme: '5 - Extreme',
  norating: 'No Rating',
  earlyseason: 'Early Season',
})

/** The API also sends CSS colour names in `highestDanger.colour`. */
const CSS_COLOUR_NAMES: Readonly<Record<string, string>> = Object.freeze({
  green: DANGER_RATING_COLOURS.low,
  yellow: DANGER_RATING_COLOURS.moderate,
  orange: DANGER_RATING_COLOURS.considerable,
  red: DANGER_RATING_COLOURS.high,
  black: DANGER_RATING_COLOURS.extreme,
  white: DANGER_RATING_COLOURS.norating,
  grey: DANGER_RATING_COLOURS.norating,
  gray: DANGER_RATING_COLOURS.norating,
  blue: DANGER_RATING_COLOURS.earlyseason,
})

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const asString = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)

/** A hex colour as the API gives it (or a CSS name it uses); anything else is no rating grey. */
export function apiColour(colour: string | null | undefined): string | null {
  if (!colour) return null
  const text = colour.trim()
  if (/^#[0-9a-f]{3,8}$/i.test(text)) return text
  return CSS_COLOUR_NAMES[text.toLowerCase()] ?? null
}

/** The colour for a danger value, falling back to the API's own colour for values we do not know. */
export function dangerColour(value: string | null | undefined, colour?: string | null): string {
  if (value && DANGER_RATING_COLOURS[value]) return DANGER_RATING_COLOURS[value]
  return apiColour(colour) ?? DANGER_RATING_COLOURS.norating
}

/** `3 - Considerable` for `considerable`; the API's display text where it sends one. */
export function dangerLabel(value: string, display?: string | null): string {
  if (display && display.trim()) return display.trim()
  return DANGER_LABELS[value] ?? value
}

export interface DangerRating {
  value: string
  display: string
  colour: string
}

function dangerRating(value: unknown, display?: unknown, colour?: unknown): DangerRating {
  const raw = asString(value) ?? 'norating'
  const shown = asString(display)
  return { value: raw, display: dangerLabel(raw, shown), colour: dangerColour(raw, asString(colour)) }
}

export interface ForecastRegion {
  id: string
  name: string
  productId: string | null
  url: string | null
  owner: string | null
  highest: DangerRating
  /** The current icon's ratings by elevation band, raw values (`considerable`); empty when none. */
  bands: { alp: string | null; tln: string | null; btl: string | null }
}

const bandValue = (ratings: unknown, band: 'alp' | 'tln' | 'btl'): string | null => {
  if (!isRecord(ratings)) return null
  const value = ratings[band]
  if (typeof value === 'string') return value
  if (isRecord(value) && typeof value.value === 'string') return value.value
  return null
}

const timeWindowContains = (icon: Record<string, unknown>, now: Date): boolean => {
  const from = Date.parse(typeof icon.from === 'string' ? icon.from : '')
  const to = Date.parse(typeof icon.to === 'string' ? icon.to : '')
  const t = now.getTime()
  return (Number.isNaN(from) || from <= t) && (Number.isNaN(to) || t <= to)
}

/** The metadata's active ratings icon (`from`..`to` around `now`), or its last one. */
function activeIcon(icons: unknown, now: Date): Record<string, unknown> | null {
  if (!Array.isArray(icons)) return null
  const list = icons.filter(isRecord)
  if (!list.length) return null
  return list.find((icon) => timeWindowContains(icon, now)) ?? list[list.length - 1]
}

/** The metadata endpoint: one entry per forecast area, keyed by area id. Malformed entries are skipped. */
export function parseForecastMetadata(payload: unknown, now: Date = new Date()): Map<string, ForecastRegion> {
  const regions = new Map<string, ForecastRegion>()
  if (!Array.isArray(payload)) return regions
  for (const entry of payload) {
    if (!isRecord(entry) || !isRecord(entry.area)) continue
    const id = asString(entry.area.id)
    if (!id) continue
    const product = isRecord(entry.product) ? entry.product : {}
    const owner = isRecord(entry.owner) ? asString(entry.owner.display) : null
    const highest = isRecord(entry.highestDanger) ? entry.highestDanger : {}
    const icon = activeIcon(entry.icons, now)
    regions.set(id, {
      id,
      name: asString(entry.area.name) ?? '',
      productId: asString(product.id),
      url: asString(entry.url),
      owner,
      highest: dangerRating(highest.value, highest.display, highest.colour),
      bands: {
        alp: bandValue(icon?.ratings, 'alp'),
        tln: bandValue(icon?.ratings, 'tln'),
        btl: bandValue(icon?.ratings, 'btl'),
      },
    })
  }
  return regions
}

export interface ForecastArea {
  id: string
  geometry: GeoJSON.Geometry
  centroid: [number, number] | null
}

/** The areas endpoint as a validated list; throws on a payload that is not a GeoJSON FeatureCollection. */
export function parseForecastAreas(payload: unknown): ForecastArea[] {
  if (!isRecord(payload) || payload.type !== 'FeatureCollection' || !Array.isArray(payload.features))
    throw new Error('Avalanche Canada returned no forecast areas')
  const areas: ForecastArea[] = []
  for (const feature of payload.features) {
    if (!isRecord(feature) || !isRecord(feature.geometry)) continue
    const type = feature.geometry.type
    if (type !== 'Polygon' && type !== 'MultiPolygon') continue
    const properties = isRecord(feature.properties) ? feature.properties : {}
    const id = asString(feature.id) ?? asString(properties.id)
    if (!id || !Array.isArray(feature.geometry.coordinates)) continue
    const centroid = Array.isArray(properties.centroid) && properties.centroid.length >= 2 ? properties.centroid : null
    const point =
      centroid && typeof centroid[0] === 'number' && typeof centroid[1] === 'number'
        ? ([centroid[0], centroid[1]] as [number, number])
        : null
    areas.push({ id, geometry: feature.geometry as unknown as GeoJSON.Geometry, centroid: point })
  }
  return areas
}

export interface ForecastAreaProperties {
  id: string
  name: string | null
  owner: string | null
  rating: string
  danger: string
  dangerColor: string
  productId: string | null
  url: string | null
  alp: string | null
  tln: string | null
  btl: string | null
}

/** The areas joined to their metadata for the map: every region carries its colour and product id. */
export function joinForecastAreas(
  areas: readonly ForecastArea[],
  regions: ReadonlyMap<string, ForecastRegion>,
): GeoJSON.FeatureCollection<GeoJSON.Geometry, ForecastAreaProperties> {
  return {
    type: 'FeatureCollection',
    features: areas.map((area) => {
      const region = regions.get(area.id)
      return {
        type: 'Feature',
        id: area.id,
        geometry: area.geometry,
        properties: {
          id: area.id,
          name: region?.name || null,
          owner: region?.owner ?? null,
          rating: region?.highest.value ?? 'norating',
          danger: region?.highest.display ?? DANGER_LABELS.norating,
          dangerColor: region?.highest.colour ?? DANGER_RATING_COLOURS.norating,
          productId: region?.productId ?? null,
          url: region?.url ?? null,
          alp: region?.bands.alp ?? null,
          tln: region?.bands.tln ?? null,
          btl: region?.bands.btl ?? null,
        },
      }
    }),
  }
}

/** Share the requests and the metadata join, letting each client supply its own abortable reader. */
export type ReadForecast = (url: string) => Promise<unknown>
export async function readForecastMap(get: ReadForecast) {
  const [shapes, metadata] = await Promise.all([get(forecastUrls.areas), get(forecastUrls.metadata)])
  const regions = parseForecastMetadata(metadata)
  return { areas: joinForecastAreas(parseForecastAreas(shapes), regions), regions }
}

const ENTITIES: Readonly<Record<string, string>> = Object.freeze({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
})

function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, name: string) => {
    if (name.startsWith('#x') || name.startsWith('#X')) {
      const code = Number.parseInt(name.slice(2), 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    if (name.startsWith('#')) {
      const code = Number.parseInt(name.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    return ENTITIES[name.toLowerCase()] ?? match
  })
}

/**
 * Forecast highlights, summaries and comments arrive as a little HTML (`<p>`, `<ul>`, `<strong>`, `<br>`).
 * This keeps their words and paragraphs and drops every tag, so they render as text, never as markup.
 */
export function htmlToText(html: string): string {
  if (!html) return ''
  const text = html
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*li[^>]*>/gi, '\n• ')
    .replace(/<\/\s*(p|div|li|h[1-6]|tr)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
  return decodeEntities(text)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n+(?=• )/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export interface ForecastDay {
  day: string
  alpine: DangerRating
  treeline: DangerRating
  belowTreeline: DangerRating
}

export interface ForecastProblem {
  title: string
  comment: string
  factors: Array<{ label: string; value: string }>
}

export interface ForecastSummary {
  title: string
  text: string
}

export interface ForecastProduct {
  id: string | null
  areaId: string
  /** The product's own title (`report.title`), a list of forecast zones; the metadata's name is preferred. */
  title: string
  owner: string | null
  forecaster: string | null
  url: string | null
  issued: string | null
  validUntil: string | null
  timezone: string | null
  highlights: string
  confidence: string
  days: ForecastDay[]
  summaries: ForecastSummary[]
  problems: ForecastProblem[]
  advice: string[]
  notifications: string[]
}

const bandRating = (ratings: Record<string, unknown> | null, band: 'alp' | 'tln' | 'btl'): DangerRating => {
  const entry = ratings && isRecord(ratings[band]) ? ratings[band] : null
  const nested = entry && isRecord(entry.rating) ? entry.rating : null
  const value = asString(nested?.value) ?? asString(nested)
  return dangerRating(value ?? 'norating', asString(nested?.display))
}

function parseDay(entry: unknown): ForecastDay | null {
  if (!isRecord(entry)) return null
  const ratings = isRecord(entry.ratings) ? entry.ratings : null
  const date = isRecord(entry.date) ? entry.date : null
  return {
    day: asString(date?.display) ?? '',
    alpine: bandRating(ratings, 'alp'),
    treeline: bandRating(ratings, 'tln'),
    belowTreeline: bandRating(ratings, 'btl'),
  }
}

function parseProblem(entry: unknown): ForecastProblem | null {
  if (!isRecord(entry)) return null
  const type = isRecord(entry.type) ? asString(entry.type.display) : null
  if (!type) return null
  const factors = Array.isArray(entry.factors)
    ? entry.factors.flatMap((factor) => {
        if (!isRecord(factor)) return []
        const label = isRecord(factor.type) ? asString(factor.type.display) : null
        const graphic = isRecord(factor.graphic) ? factor.graphic : null
        const value = graphic ? asString(graphic.alt) : null
        return label && value ? [{ label: label.replace(/\?$/, ''), value }] : []
      })
    : []
  return { title: type, comment: htmlToText(asString(entry.comment) ?? ''), factors }
}

/** A `products/{id}` or `products/point` response; `null` when no forecast area answered (an empty point). */
export function parseForecastProduct(payload: unknown): ForecastProduct | null {
  if (!isRecord(payload)) return null
  const area = isRecord(payload.area) ? payload.area : {}
  const areaId = asString(area.id) ?? asString(area.name) ?? ''
  const report = isRecord(payload.report) ? payload.report : {}
  const owner = isRecord(payload.owner) ? payload.owner : {}
  const days = Array.isArray(report.dangerRatings)
    ? report.dangerRatings.flatMap((entry) => {
        const day = parseDay(entry)
        return day ? [day] : []
      })
    : []
  const title = asString(report.title) ?? ''
  if (!areaId && !title && !days.length) return null
  const summaries = Array.isArray(report.summaries)
    ? report.summaries.flatMap((entry) => {
        if (!isRecord(entry)) return []
        const type = isRecord(entry.type) ? asString(entry.type.display) : null
        const text = htmlToText(asString(entry.content) ?? '')
        return text ? [{ title: type ?? 'Summary', text }] : []
      })
    : []
  const problems = Array.isArray(report.problems)
    ? report.problems.flatMap((entry) => {
        const problem = parseProblem(entry)
        return problem ? [problem] : []
      })
    : []
  const advice = Array.isArray(report.terrainAndTravelAdvice)
    ? report.terrainAndTravelAdvice.flatMap((entry) => {
        const text =
          typeof entry === 'string'
            ? htmlToText(entry)
            : isRecord(entry)
              ? htmlToText(asString(entry.content) ?? '')
              : ''
        return text ? [text] : []
      })
    : []
  const notifications = Array.isArray(payload.notifications)
    ? payload.notifications.flatMap((entry: unknown) => {
        if (!isRecord(entry)) return []
        const text = htmlToText(asString(entry.content) ?? '')
        return text ? [text] : []
      })
    : []
  const confidenceRating =
    isRecord(report.confidence) && isRecord(report.confidence.rating) ? report.confidence.rating : null
  const confidenceStatements =
    isRecord(report.confidence) && Array.isArray(report.confidence.statements)
      ? report.confidence.statements.filter((line): line is string => typeof line === 'string' && !!line.trim())
      : []
  const confidence = [asString(confidenceRating?.display), ...confidenceStatements].filter(Boolean).join(' — ')
  return {
    id: asString(payload.id),
    areaId: areaId || title,
    title,
    owner: asString(owner.display),
    forecaster: asString(report.forecaster),
    url: asString(payload.url),
    issued: asString(report.dateIssued),
    validUntil: asString(report.validUntil),
    timezone: asString(report.timezone),
    highlights: htmlToText(asString(report.highlights) ?? ''),
    confidence,
    days,
    summaries,
    problems,
    advice,
    notifications,
  }
}

/** A forecast moment in its forecast timezone, e.g. `Sat, Dec 19, 3:00 p.m.`; empty when unreadable. */
export function formatForecastTime(iso: string | null | undefined, timezone?: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const options: Intl.DateTimeFormatOptions = {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }
  try {
    return new Intl.DateTimeFormat('en-CA', timezone ? { ...options, timeZone: timezone } : options).format(date)
  } catch {
    return new Intl.DateTimeFormat('en-CA', options).format(date)
  }
}
