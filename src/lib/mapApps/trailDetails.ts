/** Optional data on line features. The tile and the search row use the same schema.
 * A trail can supply numbers and plain text, never a request URL or markup. */
export type TrailDetails = {
  at: [number, number]
  distance?: number
  climb?: number
  descent?: number
  seconds?: number
  grade?: number
  area?: string
  surface?: string
  direction?: string
  description?: string
  report?: string
  tags?: string
  profile?: number[]
  terrain?: 'cop30' | 'cop30-profile' | 'cop30-parts'
  route?: 'Access road' | 'Chair lift'
  /** Runtime copy only, never accepted from a ZIP. */
  estimated?: boolean
  relative?: boolean
}

function valid(condition: unknown): asserts condition {
  if (!condition) throw Error('Invalid trail details in the Mini map.')
}

export function parseTrailDetails(value: unknown): TrailDetails {
  valid(value && typeof value === 'object' && !Array.isArray(value))
  const row = value as Record<string, unknown>
  const at = row.at
  valid(
    Array.isArray(at) &&
      at.length === 2 &&
      at.every(Number.isFinite) &&
      Math.abs(at[0]) <= 180 &&
      Math.abs(at[1]) <= 90,
  )
  const result: TrailDetails = { at: [at[0], at[1]] }
  if (Object.keys(row).length === 1) return result
  for (const [key, v] of Object.entries(row)) {
    switch (key) {
      case 'at':
        break
      case 'distance':
      case 'climb':
      case 'descent':
      case 'seconds':
      case 'grade':
        valid(
          typeof v === 'number' &&
            Number.isFinite(v) &&
            v >= (key === 'grade' ? -1000 : 0) &&
            v <= (key === 'grade' ? 1000 : 1e8),
        )
        result[key] = v
        break
      case 'area':
      case 'direction':
      case 'description':
      case 'report':
      case 'tags':
      case 'surface':
        valid(typeof v === 'string' && v.length <= 600 && !/\p{Cc}/u.test(v))
        result[key] = v.trim()
        break
      case 'profile':
        valid(
          Array.isArray(v) &&
            v.length >= 2 &&
            v.length <= 160 &&
            v.every((n) => Number.isFinite(n) && Math.abs(n) <= 12000),
        )
        result.profile = v
        break
      case 'terrain':
        valid(v === 'cop30' || v === 'cop30-profile' || v === 'cop30-parts')
        result.terrain = v
        break
      case 'route':
        valid(v === 'Access road' || v === 'Chair lift')
        result.route = v
        break
      case 'relative':
        valid(typeof v === 'boolean')
        result.relative = v
        break
      default:
        throw Error('Unsupported trail property.')
    }
  }
  if (result.terrain) {
    valid(!result.relative && result.climb != null && result.descent != null)
    valid(result.terrain === 'cop30-parts' ? !result.profile && result.grade == null : !!result.profile)
    result.estimated = true
  }
  return result
}

export function tileTrailDetails(value: unknown) {
  if (typeof value !== 'string' || value.length > 4096) return
  try {
    return parseTrailDetails(JSON.parse(value))
  } catch {
    return
  }
}

// The same trail can be drawn by multiple providers. Keep the top hit when
// trails cross, but prefer a recording with a profile for the same name.
export function trailHit<T extends { properties: Record<string, unknown> | null }>(hits: readonly T[]) {
  const top = hits[0]
  const p = top?.properties
  if (!p?.trail || !p.name) return top
  let best = top
  let priority = 0
  for (const hit of hits) {
    if (hit.properties?.name !== p.name) continue
    const trail = tileTrailDetails(hit.properties.trail)
    if (!trail?.profile) continue
    const rank = trail.relative || trail.terrain === 'cop30-profile' ? 2 : trail.estimated ? 1 : 3
    if (rank > priority) {
      best = hit
      priority = rank
    }
    if (rank === 3) break
  }
  return best
}

export interface TrailRecord {
  name: string
  source: string
  quality: string
  difficulty: string
  ratingColor?: string
  sourceRatings?: boolean
  activities: string
  lengthM: number
  region: string
  trail: TrailDetails
}

// The labels and thresholds follow Shenandoah. The colours are PGMaps' own.
export const hikingScale = [
  { label: 'Easiest', color: '#15834F' },
  { label: 'Moderate', color: '#2276CF' },
  { label: 'Moderately strenuous', color: '#DA920D' },
  { label: 'Strenuous', color: '#D7492B' },
  { label: 'Very strenuous', color: '#943D9F' },
] as const

// Shenandoah NPS hiking estimate: sqrt(2 × ascent in feet × miles).
// https://www.nps.gov/shen/planyourvisit/how-to-determine-hiking-difficulty.htm
// Physical effort only. A net grade cannot recover total ascent on a rolling
// trail, and a relative trace has no vertical units. Never infer a bike rating.
// Square the score thresholds so the same comparison works directly on
// length × climb (m²) in each vector tile, without parsing the JSON profile.
export const hikingLimits = [50, 100, 150, 200].map((score) => (score ** 2 * 0.3048 * 1609.344) / 2)

export function hikingRating(metres: number, climb: number | undefined) {
  // Measured zero gain is different from missing gain.
  if (metres <= 0 || !Number.isFinite(metres) || climb == null || climb < 0 || !Number.isFinite(climb)) return
  return hikingProductRating(metres * climb)
}

// Packaged vector tiles already store the product, including zero on level trails.
export function hikingProductRating(product: unknown) {
  if (typeof product !== 'number' || !Number.isFinite(product) || product < 0) return
  if (product < hikingLimits[0]) return hikingScale[0]
  if (product < hikingLimits[1]) return hikingScale[1]
  if (product < hikingLimits[2]) return hikingScale[2]
  return product <= hikingLimits[3] ? hikingScale[3] : hikingScale[4]
}

export function hikingEffort(metres: number, climb: number | undefined) {
  return hikingRating(metres, climb)?.label
}

type TrailFact = [label: string, value: string, color?: string]

export function trailSummary(row: TrailRecord, reversed = false) {
  const t = row.trail
  const length = t.distance || row.lengthM
  const canReverse = !!t.profile && length > 0
  const reverse = canReverse && reversed
  const profile = reverse ? t.profile?.slice().reverse() : t.profile
  const climb = reverse ? t.descent : t.climb
  const descent = reverse ? t.climb : t.descent
  const stats: TrailFact[] = []
  const estimated = t.estimated && t.terrain !== 'cop30-profile'
  if (length)
    stats.push([
      t.distance ? 'Distance' : 'Mapped length',
      length >= 1000 ? +(length / 1000).toFixed(2) + ' km' : Math.round(length) + ' m',
    ])
  if (climb != null) stats.push([estimated ? 'Est. climb' : 'Climb', Math.round(climb) + ' m'])
  if (descent != null) stats.push([estimated ? 'Est. descent' : 'Descent', Math.round(descent) + ' m'])
  if (t.seconds) {
    const n = Math.round(t.seconds)
    stats.push([
      'Avg time',
      [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60].map((x) => String(x).padStart(2, '0')).join(':'),
    ])
  }
  // Activities remain available in search and the table. Keep the sheet
  // focused on this route and put a lone distance and rating side by side.
  const facts: TrailFact[] = []
  const effort = t.route || row.sourceRatings ? undefined : hikingRating(length, climb)
  if (t.route) {
    facts.push(['Route type', t.route])
  } else if (effort) {
    facts.push(['Est. hiking effort', effort.label, effort.color])
  } else if (row.difficulty && row.difficulty.toLowerCase() !== 'unknown') {
    const routeType = /^(access|second access|chair lift)$/i.test(row.difficulty)
    const rating: TrailFact = [routeType ? 'Route type' : 'Source rating', row.difficulty]
    if (row.ratingColor) rating.push(row.ratingColor)
    if (stats.length === 0 || (length && stats.length === 1)) stats.push(rating)
    else facts.push(rating)
  }
  if (t.direction) facts.push(['Direction', t.direction])
  if (t.surface) facts.push(['Trail type', t.surface])
  if (t.grade != null)
    facts.push([estimated ? 'Est. grade' : 'Avg grade', +(reverse ? -t.grade : t.grade).toFixed(1) + '%'])
  const place = [t.area, row.region].filter(Boolean).join(' · ')
  return {
    length,
    stats,
    facts,
    place,
    profile,
    canReverse,
    profileColor: row.sourceRatings ? row.ratingColor : effort?.color,
  }
}
