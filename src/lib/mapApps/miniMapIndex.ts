import type { MiniAppManifest } from './miniApp'
import { parseTrailDetails, type TrailDetails } from './trailDetails'
import { estimateOf, rateTrail, trailNumbers, type RatingId } from './trailRatings'

export type MiniMapRow = {
  id: number
  layer: string
  name: string
  bounds: [number, number, number, number]
  source: string
  quality: string
  difficulty: string
  activities: string
  lengthM: number
  region: string
  trail?: TrailDetails
}

export const maxIndexBytes = 40 * 1024 * 1024
export const maxIndexLine = 4096

type RatedRow = Pick<MiniMapRow, 'lengthM' | 'difficulty' | 'trail'>
export function miniMapRating(row: RatedRow, rating: RatingId) {
  const numbers = trailNumbers(row)
  return numbers && rateTrail(rating, numbers)
}

export function miniMapDifficulty(row: RatedRow, rating: RatingId = 'effort') {
  if (row.trail?.route) return row.trail.route
  const level = miniMapRating(row, rating)
  return level ? level.label + estimateOf(rating)!.suffix : row.difficulty
}

// Only keep the IDs that override a packaged colour, grouped by source layer
// and effort. Never send the search records or profile arrays to the renderer.
export type HikingGroups = Map<string, Map<string, number[]>>

function requireValid(value: unknown): asserts value {
  if (!value) throw Error('Invalid mini map search index. Check the feature IDs, layers, bounds and counts.')
}
function field(value: unknown): string {
  requireValid(typeof value === 'string' && value.length <= 1024 && !/\p{Cc}/u.test(value))
  return value.trim()
}

// Validate every record before committing a download, without retaining all
// the row objects in memory. Only a search/table session needs the full list.
export function indexReader(manifest: MiniAppManifest, rows?: MiniMapRow[]) {
  const counts = new Map(manifest.layers.map((l) => [l.id, l.count]))
  const labels = new Map(manifest.layers.map((l) => [l.id, l.label]))
  const baked = manifest.layers.some((layer) => layer.hiking)
  const ids = new Set<number>()
  const hiking: HikingGroups = new Map()
  return {
    async read(text: string) {
      let start = 0
      while (start < text.length) {
        let end = text.indexOf('\n', start)
        if (end < 0) end = text.length
        requireValid(end > start && end - start <= maxIndexLine)
        let entry: unknown
        try {
          entry = JSON.parse(text.slice(start, end))
        } catch {
          throw Error('Invalid mini map search record.')
        }
        start = end + 1
        requireValid(Array.isArray(entry) && (entry.length === 13 || entry.length === 14))
        const [id, layer, name, w, s, e, n, source, quality, difficulty, activities, lengthM, region] = entry
        const remaining = counts.get(layer)
        requireValid(
          remaining && remaining > 0 && Number.isSafeInteger(id) && id > 0 && !ids.has(id) && ids.size < 250000,
        )
        requireValid(
          [w, s, e, n, lengthM].every(Number.isFinite) &&
            w >= -180 &&
            w <= e &&
            e <= 180 &&
            s >= -90 &&
            s <= n &&
            n <= 90 &&
            lengthM >= 0,
        )
        const row: MiniMapRow = {
          id,
          layer,
          name: field(name),
          bounds: [w, s, e, n],
          source: field(source),
          quality: field(quality),
          difficulty: field(difficulty),
          activities: field(activities),
          lengthM,
          region: field(region),
        }
        ids.add(id)
        if (entry.length === 14) row.trail = parseTrailDetails(entry[13])
        counts.set(layer, remaining - 1)
        if (rows) {
          rows.push(row)
          searchTerms.set(row, terms(row, labels.get(layer)))
        } else if (!baked) {
          const effort = miniMapRating(row, 'effort')
          if (effort) {
            const groups = hiking.get(layer) ?? new Map<string, number[]>()
            const members = groups.get(effort.color) ?? []
            members.push(id)
            groups.set(effort.color, members)
            hiking.set(layer, groups)
          }
        }
        if (ids.size % 1500 === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0))
      }
    },
    finish() {
      requireValid([...counts.values()].every((n) => n === 0))
      return hiking
    },
  }
}

export async function parseMiniMapIndex(text: string, manifest: MiniAppManifest) {
  requireValid(text.length <= maxIndexBytes)
  const rows: MiniMapRow[] = []
  const reader = indexReader(manifest, rows)
  await reader.read(text)
  reader.finish()
  return rows
}

const searchTerms = new WeakMap<MiniMapRow, string>()
function fold(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/['’]/g, '').replace(/[-_/]/g, ' ')
}
export function miniMapProfile(row: MiniMapRow) {
  if (!row.trail?.profile) return ''
  if (row.trail.estimated) return 'Est. terrain profile'
  return row.trail.relative ? 'Relative profile' : 'Elevation profile'
}
function terms(row: MiniMapRow, label = row.layer) {
  const trail = row.trail
  const extra =
    trail && (trail.profile || trail.tags || trail.area || trail.surface)
      ? [miniMapProfile(row), trail.tags, trail.area, trail.surface].join(' ')
      : ''
  return fold([row.name, row.region, label, row.activities, row.source, row.quality, extra].join(' '))
}
export function searchMiniMap(rows: readonly MiniMapRow[], query: string, system: RatingId = 'effort'): MiniMapRow[] {
  const words = fold(query).trim().split(/\s+/)
  if (!words[0]) return rows.slice()
  // Prefer a complete name even when followed by filters ("Trout easiest").
  // Preserve package order within each group, without sorting the entire index.
  const phrase = words.join(' ')
  const exact: MiniMapRow[] = []
  const filtered: MiniMapRow[] = []
  const prefix: MiniMapRow[] = []
  const other: MiniMapRow[] = []
  for (const row of rows) {
    const text = searchTerms.get(row) ?? terms(row)
    let rating: string | undefined
    if (!words.every((word) => text.includes(word) || (rating ??= fold(miniMapDifficulty(row, system))).includes(word)))
      continue
    const name = fold(row.name).trim().replace(/\s+/g, ' ')
    if (phrase === name) exact.push(row)
    else if (name && phrase.startsWith(name + ' ')) filtered.push(row)
    else if (name.startsWith(words[0])) prefix.push(row)
    else other.push(row)
  }
  return exact.concat(filtered, prefix, other)
}

export function miniMapRowTitle(row: MiniMapRow, manifest: MiniAppManifest) {
  return row.name || (manifest.layers.find((l) => l.id === row.layer)?.label ?? 'Feature') + ' #' + row.id
}
export function miniMapDistance(row: Pick<MiniMapRow, 'trail' | 'lengthM'>) {
  const m = row.trail?.distance || row.lengthM
  return m >= 1000 ? +(m / 1000).toFixed(2) + ' km' : m > 0 ? Math.round(m) + ' m' : ''
}

export function miniMapRowDetails(
  row: Pick<MiniMapRow, 'region' | 'difficulty' | 'activities' | 'lengthM' | 'source' | 'quality' | 'trail'>,
  rating: RatingId = 'effort',
) {
  const length = miniMapDistance(row)
  return [
    row.trail?.profile && 'Profile',
    row.region,
    miniMapDifficulty(row, rating),
    length,
    row.activities,
    row.source,
    row.quality,
  ]
    .filter(Boolean)
    .join(' · ')
}

// Keep all terms for filtering and the table. A trail result just needs its
// swatch, name and length, except when selecting it will reveal a layer.
export function miniMapSearchRow(row: MiniMapRow, layer: string | undefined, hidden: boolean) {
  if (row.layer === 'parking') {
    const [lon, lat] = row.bounds
    return {
      detail: [hidden && 'Hidden layer', row.region, lat.toFixed(5) + ', ' + lon.toFixed(5)]
        .filter(Boolean)
        .join(' · '),
      distance: '',
    }
  }
  return {
    detail: [hidden && 'Hidden layer', !row.trail && layer, !row.trail && miniMapRowDetails(row)]
      .filter(Boolean)
      .join(' · '),
    distance: row.trail ? miniMapDistance(row) : '',
  }
}
