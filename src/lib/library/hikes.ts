/** The BC guide is an app asset. Never feed a user ZIP to this reader.
 * The library owns saved copies. Suggestions are whole trips, never graph edges. */
import { strFromU8, unzipSync } from 'fflate'
import { formatDuration } from '@pgmaps/geo-toolkit/calculations/travel-time'
import { guideHours } from './stats'
import { rateTrail } from '../mapApps/trailRatings'
import type { LngLat } from '../routeTools/geometry'
import type { TrailShape } from '../routeTools/trailShape'
import type { PersonalRates } from '../routeTools/profile'
import { MAX_LIST_ITEMS, MAX_VERTICES, normaliseContent, type LibraryContent } from './model'
import type { LibraryStore } from './store'
import { contentHash, sameContent } from './hash'
import { TRAIL_SHAPES } from './trailItems'

export const HIKE_KINDS = ['Day hike', 'Short walk', 'Multi-day', 'Camp approach', 'From camp'] as const
export const HIKE_NOTICE =
  'Computer-generated suggestions. Check access, closures, terrain and weather before leaving. Walking time excludes breaks and route finding.'
export const HIKE_FILTERS = {
  shape: ['All shapes', ...TRAIL_SHAPES],
  kind: ['All trips', ...HIKE_KINDS],
  distance: ['Any distance', 'Up to 5 km', '5–10 km', '10–20 km', 'Over 20 km'],
  climb: ['Any ascent', 'Up to 200 m', 'Up to 500 m', 'Up to 1,000 m'],
  feature: ['All stops', 'Viewpoint', 'Lake', 'Peak', 'Spring', 'Camp', 'Hut', 'Waterfall'],
  grade: ['Any grade', 'T1–T2', 'T1–T3', 'T4 or higher', 'Unknown grade'],
  road: ['Any road share', 'Under 25% road', 'No mapped road'],
  sort: ['By area', 'Shortest first', 'Least ascent', 'By name'],
}
export type HikeFilters = Record<keyof typeof HIKE_FILTERS, string>
export const ALL_HIKES: HikeFilters = {
  shape: HIKE_FILTERS.shape[0],
  kind: HIKE_FILTERS.kind[0],
  distance: HIKE_FILTERS.distance[0],
  climb: HIKE_FILTERS.climb[0],
  sort: HIKE_FILTERS.sort[0],
  feature: HIKE_FILTERS.feature[0],
  grade: HIKE_FILTERS.grade[0],
  road: HIKE_FILTERS.road[0],
}
export const HIKE_PAGE_SIZE = 30
export interface Hike {
  key: string
  title: string
  area: string
  slug: string
  shape: TrailShape
  kind: (typeof HIKE_KINDS)[number]
  metres: number
  gain: number
  loss: number
  sac: number
  start: string
  destination: string
  uphill?: boolean
  returnBy: string
  startAt: LngLat
  features: string[]
  road: number
}
type Place = [type: string, name: string, km: number | null, point: LngLat]
interface RouteData {
  line: LngLat[]
  profile: number[]
  via: string[]
  places: Place[]
}
type Index = { date: string; build: string; credit: string; terrain: string; rows: Hike[] }
export type HikeGuide = ReturnType<typeof readHikeGuide>
export type HikeDetail = ReturnType<HikeGuide['detail']>
const fold = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]/g, '').replace(/[-_/]/g, ' ')
export const hikeIdentity = (h: Hike) => h.slug + '/' + h.key
export const hikeUrl = (h: Hike) => 'https://www.hikeratlas.com/hikes/canada/british-columbia/' + h.slug
export const hikeDistance = (h: Hike) => (h.metres < 1000 ? h.metres + ' m' : h.metres / 1000 + ' km')
export const hikeCaption = (h: Hike) => [h.shape, hikeDistance(h), h.gain + ' m up'].join(' · ')

export function hikeFacts(h: Hike, rate?: PersonalRates) {
  const time = guideHours(h, rate)
  const effort = rateTrail('effort', { metres: h.metres, climb: h.gain })?.label
  return {
    stats: [
      ['Distance', hikeDistance(h)],
      ['Ascent', h.gain + ' m'],
      ['Descent', h.loss + ' m'],
      ['Est. walk', formatDuration(time)],
    ] as const,
    effort: 'Est. effort · ' + effort,
    grade: h.sac
      ? 'Hardest mapped section · SAC T' + h.sac + (h.sac >= 4 ? ' · Scrambling' : '')
      : 'Technical grade unknown',
  }
}

// Unpack only the directory and the last area requested. Titles alone aren't unique.
export function readHikeGuide(bytes: Uint8Array) {
  function member<T>(name: string): T {
    const files = unzipSync(bytes, { filter: (f) => f.name === name && f.originalSize < 4 * 1024 * 1024 })
    if (!files[name]) throw Error('Incomplete hike guide. Reload the guide and try again.')
    return JSON.parse(strFromU8(files[name])) as T
  }
  const index = member<Index>('index.json')
  const terms = new Map(
    index.rows.map((h) => [h, fold([h.title, h.area, h.start, h.destination, h.shape, h.kind].join(' '))]),
  )
  const areas = new Map<string, Hike[]>()
  for (const h of index.rows) {
    const group = areas.get(h.slug) ?? []
    group.push(h)
    areas.set(h.slug, group)
  }
  let current: { slug: string; routes: Record<string, RouteData> } | undefined
  function detail(h: Hike) {
    if (current?.slug !== h.slug) current = { slug: h.slug, routes: member(h.slug + '.json') }
    const r = current.routes[h.key]
    if (!r || r.line.length < 2 || r.line.length > MAX_VERTICES) throw Error('This hike has no complete route.')
    const source = { name: 'Hiker Atlas', attribution: index.credit, url: hikeUrl(h) }
    const facts = hikeFacts(h)
    const description = [
      h.area,
      h.kind + ' · ' + hikeCaption(h) + ' · ' + h.loss + ' m down',
      'Start at ' + h.start + '.',
      h.returnBy && 'One way. Check the return via ' + h.returnBy + '.',
      h.uphill && 'Grouse Grind is uphill only. Do not descend the Grind.',
      facts.grade + '.',
      r.via.length ? 'Via ' + r.via.join(', ') + '.' : '',
      'Hiker Atlas · ' + index.date + '. ' + HIKE_NOTICE,
    ]
      .filter(Boolean)
      .join('\n')
    const places: Place[] = [['start', h.start, 0, r.line[0]], ...r.places]
    const route = normaliseContent({
      trail: {
        ref: hikeIdentity(h),
        area: h.area,
        oneWay: h.returnBy || (h.uphill ? 'Grouse Grind is uphill only' : undefined),
        stops: places,
        terrain: { metres: h.metres, gain: h.gain, loss: h.loss, profile: r.profile, credit: index.terrain },
      },
      kind: 'route',
      title: h.title,
      notes: description,
      source,
      tags: [h.shape, h.kind, 'Hiker Atlas', h.area],
      geometry: { type: 'LineString', coordinates: r.line },
    })
    if (!route) throw Error('Invalid hike geometry.')
    const items = [route]
    for (const [type, name, , point] of places) {
      const place = normaliseContent({
        kind: 'waypoint',
        title: name,
        source,
        tags: [type, 'Hiker Atlas', h.area],
        notes: [h.area, type].join(' · '),
        geometry: { type: 'Point', coordinates: point },
      })
      if (!place) throw Error('Invalid place on hike.')
      items.push(place)
    }
    return { h, items, places, profile: r.profile, via: r.via, url: source.url }
  }
  return {
    index,
    areas,
    detail,
    search(text: string, filters: HikeFilters, area?: string) {
      // Resolve a pasted area/hike page against the bundled rows only. Several
      // possible itineraries can share a destination page.
      const address =
        /^https:\/\/(?:www\.)?hikeratlas\.com\/hikes\/canada\/british-columbia\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?\/?(?:[?#].*)?$/i.exec(
          text.trim(),
        )
      const scope = address ? address[1].toLowerCase() : area
      const words = fold(address ? (address[2] ?? '') : text.trim()).split(/\s+/)
      const { shape, kind, climb, distance, sort } = filters
      const maxClimb = [Infinity, 200, 500, 1000][HIKE_FILTERS.climb.indexOf(climb)]
      const band = HIKE_FILTERS.distance.indexOf(distance)
      const limits = [0, 5000, 10000, 20000, Infinity]
      const matches = (scope ? (areas.get(scope) ?? []) : index.rows).filter(
        (h) =>
          (kind === ALL_HIKES.kind || h.kind === kind) &&
          (shape === ALL_HIKES.shape || h.shape === shape) &&
          (filters.feature === ALL_HIKES.feature || h.features.includes(filters.feature.toLowerCase())) &&
          [true, h.sac > 0 && h.sac <= 2, h.sac > 0 && h.sac <= 3, h.sac >= 4, !h.sac][
            HIKE_FILTERS.grade.indexOf(filters.grade)
          ] &&
          [true, h.road < 25, !h.road][HIKE_FILTERS.road.indexOf(filters.road)] &&
          h.gain <= maxClimb &&
          (!band || (h.metres > limits[band - 1] && h.metres <= limits[band])) &&
          words.every((word) => terms.get(h)?.includes(word)),
      )
      if (sort === 'Shortest first') matches.sort((a, b) => a.metres - b.metres)
      if (sort === 'Least ascent') matches.sort((a, b) => a.gain - b.gain)
      if (sort === 'By name') matches.sort((a, b) => a.title.localeCompare(b.title))
      if (sort === 'By area') matches.sort((a, b) => a.area.localeCompare(b.area))
      return matches
    },
  }
}

/** Save complete copies with original credits. Reopening a suggestion never
 * updates somebody's edited list, or adds another copy of the same list. */
export async function saveHikes(store: LibraryStore, guide: HikeGuide, rows: Hike[], includePlaces = true) {
  if (!rows.length) throw Error('Choose a hike first.')
  const items: LibraryContent[] = []
  const byHash = new Map<string, LibraryContent[]>()
  for (const row of rows) {
    const content = guide.detail(row).items
    if (!includePlaces && content[0].trail) content[0].trail.stops = []
    for (const entry of includePlaces ? content : content.slice(0, 1)) {
      const key = contentHash(entry)
      const bucket = byHash.get(key) ?? []
      if (bucket.some((other) => sameContent(other, entry))) continue
      bucket.push(entry)
      byHash.set(key, bucket)
      items.push(entry)
    }
  }
  if (items.length > MAX_LIST_ITEMS)
    throw Error('This area exceeds the list limit. Save individual hikes or leave out places.')
  const saved = await store.save(items, { dedupe: true })
  const itemIds = saved.map((s) => s.item.id)
  const title = rows.length === 1 ? rows[0].title : rows[0].area
  const { lists } = await store.records()
  const existing = lists.find(
    (l) => l.itemIds.length === itemIds.length && l.itemIds.every((id, i) => itemIds[i] === id),
  )
  const list =
    existing ??
    (await store.createList(title, {
      itemIds,
      description: guide.index.credit + ' · ' + guide.index.date + '\n' + HIKE_NOTICE,
    }))
  return {
    list,
    items: saved.map((s) => s.item),
    message:
      (existing ? 'Already saved' : 'Saved') +
      ' · ' +
      list.name +
      ' · ' +
      rows.length +
      (rows.length === 1 ? ' hike' : ' hikes'),
  }
}
