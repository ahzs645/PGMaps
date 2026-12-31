/** Places worth a visit near anywhere, by what they are and how well known they are. Pure. */
import { haversineKm } from '../geo'
import { asRecord } from '../library/model'
import { elementsOf, squareBox, type SquareAt } from './squares'

export interface NearbyPlace {
  id: string
  name: string
  /** What the signs there say, where that is not the name. */
  local?: string
  category: PlaceCategory
  at: [lng: number, lat: number]
  /** How well known it is: more the more languages have a name for it, and more again with an article. */
  fame: number
  /** Its entry in Wikidata, which has its photo. */
  entry?: string
  hours?: string
  website?: string
  article?: string
}

export type PlaceCategory =
  | 'Sight'
  | 'Temple or shrine'
  | 'Museum'
  | 'Park'
  | 'View'
  | 'Bath'
  | 'Theme park'
  | 'Food'
  | 'Shopping'

/** The first that fits says what a place is. */
const CATEGORIES: [PlaceCategory, key: string, values: string][] = [
  ['Theme park', 'tourism', 'theme_park|zoo|aquarium'],
  ['Museum', 'tourism', 'museum|gallery'],
  ['View', 'tourism', 'viewpoint'],
  ['Temple or shrine', 'amenity', 'place_of_worship'],
  ['Bath', 'amenity', 'public_bath'],
  ['Food', 'amenity', 'restaurant|cafe|bar'],
  ['Shopping', 'amenity', 'marketplace'],
  ['Shopping', 'shop', 'mall|department_store'],
  ['Park', 'leisure', 'park|garden|nature_reserve'],
  ['Bath', 'natural', 'hot_spring'],
  ['View', 'natural', 'peak'],
  ['Sight', 'tourism', 'attraction'],
  ['Sight', 'historic', 'castle|monument|ruins|memorial'],
]

/** Made for visitors, so worth a dot without an entry anywhere: a bathhouse, a lookout, a small museum. */
const FOR_VISITORS: [key: string, values: string][] = [
  ['tourism', 'attraction|museum|viewpoint|theme_park|zoo|aquarium'],
  ['amenity', 'public_bath'],
  ['natural', 'hot_spring'],
]

export function placesQuery(at: SquareAt): string {
  const box = squareBox(at)
  // A chain has an entry too, the same one for every branch.
  const wanted = [
    ...CATEGORIES.map(([, key, values]) => `nwr[${key}~"^(${values})$"][name][wikidata][!brand](${box});`),
    ...FOR_VISITORS.map(([key, values]) => `nwr[${key}~"^(${values})$"][name][!wikidata][!brand](${box});`),
  ]
  return `[out:json][timeout:50];(${wanted.join('')});out tags center qt;`
}

const text = (value: unknown, most = 200) => (typeof value === 'string' ? value.trim().slice(0, most) : '')
const web = (value: unknown) => (/^https?:\/\/\S+$/i.test(text(value, 500)) ? text(value, 500) : undefined)

const ENTRY = /^Q\d{1,12}$/
const metres = (a: NearbyPlace, b: NearbyPlace) => haversineKm(a.at[1], a.at[0], b.at[1], b.at[0]) * 1000

/** The places of an answer, the best known first. */
export function readPlaces(answer: unknown): NearbyPlace[] {
  const places = new Map<string, NearbyPlace>()
  for (const { type, id, tags: all, center, ...own } of elementsOf(answer)) {
    const tags = asRecord(all) ?? {}
    const { lon, lat } = asRecord(center) ?? own
    const category = CATEGORIES.find(([, key, values]) => values.split('|').includes(text(tags[key])))?.[0]
    const sign = text(tags.name)
    const name = text(tags['name:en']) || sign
    if (!category || !name || typeof lon !== 'number' || typeof lat !== 'number') continue
    const [, language, title] = /^([a-z-]{2,12}):(.+)$/.exec(text(tags.wikipedia)) ?? []
    const entry = ENTRY.test(text(tags.wikidata)) ? text(tags.wikidata) : undefined
    const names = Object.keys(tags).filter((key) => /^name:[a-z]{2,3}$/.test(key)).length
    // The grounds and the hall of one temple are drawn apart and share an entry.
    const key = entry ?? `${String(type)}/${String(id)}`
    const fame = names + (title ? 3 : 0) + (tags.tourism ? 2 : 0) + (entry ? 1 : 0)
    if ((places.get(key)?.fame ?? -1) >= fame) continue
    places.set(key, {
      id: `${String(type)}/${String(id)}`,
      name,
      category,
      at: [+lon.toFixed(5), +lat.toFixed(5)],
      fame,
      ...(entry ? { entry } : {}),
      ...(sign && sign !== name ? { local: sign } : {}),
      ...(text(tags.opening_hours) ? { hours: text(tags.opening_hours) } : {}),
      ...(web(tags.website ?? tags.url) ? { website: web(tags.website ?? tags.url) } : {}),
      ...(title ? { article: `https://${language}.wikipedia.org/wiki/${encodeURIComponent(title)}` } : {}),
    })
  }
  const byName = new Map<string, NearbyPlace[]>()
  // A lookout or a hall drawn a second time without its entry is the same place.
  return [...places.values()]
    .sort((a, b) => b.fame - a.fame)
    .filter((place) => {
      const same = byName.get(place.name) ?? []
      if (!place.entry && same.some((other) => metres(place, other) < 150)) return false
      byName.set(place.name, [...same, place])
      return true
    })
}

/** Closer in than this every place has its dot. */
export const ALL_ZOOM = 16
const FIRST_ZOOM = 10
const APART_PX = 34
/** However much room there is, what hardly anybody has heard of waits for a closer look. */
const firstZoom = (fame: number) => (fame < 3 ? 13 : fame < 7 ? 12 : FIRST_ZOOM)

/**
 * The zoom each place comes in at, so that the dots of a view stand apart and the best known have the room first.
 * `places` may be in any order. A whole number, since a map's tiles are.
 */
export function comeInAt(places: readonly NearbyPlace[]): Map<string, number> {
  const from = new Map<string, number>()
  const byFame = [...places].sort((a, b) => b.fame - a.fame || (a.id < b.id ? -1 : 1))
  // Where each is on the whole world as a square of 1 by 1.
  const world = byFame.map(({ id, fame, at: [lng, lat] }) => ({
    id,
    first: firstZoom(fame),
    x: (lng + 180) / 360,
    y: 0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI),
  }))
  for (let zoom = FIRST_ZOOM; zoom < ALL_ZOOM; zoom++) {
    const scale = (512 * 2 ** zoom) / APART_PX
    const taken = new Map<string, [number, number][]>()
    const put = (x: number, y: number) => {
      const cell = `${Math.floor(x)}/${Math.floor(y)}`
      const there = taken.get(cell)
      if (there) there.push([x, y])
      else taken.set(cell, [[x, y]])
    }
    const free = (x: number, y: number) => {
      for (let i = Math.floor(x) - 1; i <= Math.floor(x) + 1; i++)
        for (let j = Math.floor(y) - 1; j <= Math.floor(y) + 1; j++)
          if (taken.get(`${i}/${j}`)?.some(([u, v]) => Math.hypot(u - x, v - y) < 1)) return false
      return true
    }
    for (const { id, x, y } of world) if (from.has(id)) put(x * scale, y * scale)
    for (const { id, first, x, y } of world)
      if (!from.has(id) && zoom >= first && free(x * scale, y * scale)) {
        from.set(id, zoom)
        put(x * scale, y * scale)
      }
  }
  for (const { id } of world) if (!from.has(id)) from.set(id, ALL_ZOOM)
  return from
}
