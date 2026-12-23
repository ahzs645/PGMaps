/**
 * The places the trip planner can put on the map. Kinds read whole keep their answer, so a count or a
 * pan asks nobody again; kinds from the map's own tiles are known only where those tiles carry them.
 */
import type { LucideIcon } from 'lucide-react'
import { Binoculars, Bookmark, Cctv, Fuel, Hotel, Info, ShoppingBag, Star, Tent, Utensils } from 'lucide-react'
import { readBcPlaces, readCameras, type PlaceRecord } from './loaders'

export interface PlaceKind {
  id: string
  label: string
  icon: LucideIcon
  color: string
  description: string
  shows: string
  preview: { place: string; at: readonly [number, number]; zoom: number }
  source: string
  updated: string
  credit: string
  also?: string
  /** Every place of the kind in BC. */
  read?: () => Promise<PlaceRecord[]>
  /** OpenMapTiles `poi` classes and subclasses, in tiles from zoom 14 (`TILE_PLACES_ZOOM`). */
  tileClasses?: readonly string[]
}

/** The map's own tiles hold shops, fuel and food only from here in. */
export const TILE_PLACES_ZOOM = 14

const text = (value: unknown) =>
  value === null || value === undefined ? '' : String(value).replace(/\s+/g, ' ').trim()
const titled = (value: string) =>
  value === value.toUpperCase() ? value.toLowerCase().replace(/(^|[\s(/.-])\p{L}/gu, (c) => c.toUpperCase()) : value
const clip = (value: string, length = 140) =>
  value.length > length ? `${value.slice(0, value.lastIndexOf(' ', length))}…` : value

const HELLO = 'WHSE_IMAGERY_AND_BASE_MAPS.GSR_HELLOBC'
const helloBc = (list: string) => () =>
  readBcPlaces(`${HELLO}_${list}_SVW`, ['OCCUPANT_NAME', 'DESCRIPTION', 'LOCALITY', 'SHAPE'], 'SEQUENCE_ID', (row) => {
    const town = titled(text(row.LOCALITY))
    const name = text(row.OCCUPANT_NAME) || (list === 'VISITR_CENTRES' && town ? `${town} Visitor Centre` : '')
    return name ? { name, detail: clip([town, text(row.DESCRIPTION)].filter(Boolean).join(' · ')) } : null
  })
const HELLO_SOURCE = {
  source: 'Destination BC (HelloBC), through DataBC',
  updated: 'By Destination BC, no set date',
  credit: 'Destination BC, Open Government Licence – Destination BC',
}
const TILE_SOURCE = {
  source: 'OpenStreetMap, through OpenFreeMap',
  updated: 'Weekly',
  credit: 'OpenStreetMap contributors',
}

export const PLACE_KINDS: readonly PlaceKind[] = [
  {
    id: 'pinned',
    label: 'Pinned places',
    icon: Bookmark,
    color: '#a1a1aa',
    description: 'Places you have pinned from the map, kept in this browser between visits.',
    shows: 'Your pins',
    preview: { place: 'Prince George', at: [-122.75, 53.92], zoom: 9.5 },
    source: 'This browser',
    updated: 'As you pin',
    credit: '',
    also: 'saved favourites bookmarks',
  },
  {
    id: 'camping',
    label: 'Camping',
    icon: Tent,
    color: '#22a06b',
    description: 'Recreation sites with room to camp, most of them beside a lake and first come, first served.',
    shows: 'Recreation sites, with their number of campsites',
    preview: { place: 'Francois Lake', at: [-125.6, 54.0], zoom: 8.4 },
    source: 'Recreation Sites and Trails BC, through DataBC',
    updated: 'Nightly',
    credit: 'DataBC, Open Government Licence – British Columbia',
    also: 'campground campsite tent rv recreation',
    read: () =>
      readBcPlaces(
        'WHSE_FOREST_TENURE.FTEN_REC_SITE_POINTS_SVW',
        ['PROJECT_NAME', 'NUM_CAMP_SITES', 'SITE_LOCATION', 'CLOSURE_DESCRIPTION', 'GEOMETRY'],
        'OBJECTID',
        (row) => {
          const sites = Number(row.NUM_CAMP_SITES) || 0
          return {
            name: titled(text(row.PROJECT_NAME)),
            detail: [
              sites ? `${sites} campsite${sites === 1 ? '' : 's'}` : 'Day use',
              row.SITE_LOCATION && `near ${titled(text(row.SITE_LOCATION))}`,
              row.CLOSURE_DESCRIPTION && 'closed',
            ]
              .filter(Boolean)
              .join(' · '),
          }
        },
      ),
  },
  {
    id: 'fuel',
    label: 'Fuel',
    icon: Fuel,
    color: '#5b7cfa',
    description: 'Gas, diesel and chargers. North of Prince George the next one can be a long way on.',
    shows: 'Fuel and charging stations, once you zoom in',
    preview: { place: 'Hope', at: [-121.431, 49.3755], zoom: 15.4 },
    ...TILE_SOURCE,
    also: 'gas petrol diesel station',
    tileClasses: ['fuel'],
  },
  {
    id: 'food',
    label: 'Restaurants',
    icon: Utensils,
    color: '#e0a030',
    description: 'Places to eat, from drive-throughs to pubs.',
    shows: 'Restaurants, cafés and fast food, once you zoom in',
    preview: { place: 'Kelowna', at: [-119.493, 49.887], zoom: 14.8 },
    ...TILE_SOURCE,
    also: 'food cafe coffee eat pub',
    tileClasses: ['restaurant', 'fast_food', 'cafe', 'bar', 'pub', 'beer'],
  },
  {
    id: 'visitor',
    label: 'Visitor centres',
    icon: Info,
    color: '#2ba6cb',
    description: 'Staffed centres with maps, road news and washrooms. Many also let you empty a tank or fill one.',
    shows: 'Community visitor centres',
    preview: { place: 'Southern Interior', at: [-119.6, 50.2], zoom: 6.8 },
    ...HELLO_SOURCE,
    also: 'information rv services',
    read: helloBc('VISITR_CENTRES'),
  },
  {
    id: 'attractions',
    label: 'Attractions',
    icon: Star,
    color: '#d6568c',
    description: 'Museums, hot springs, tours and lookouts that Destination BC lists.',
    shows: 'Attractions and activities',
    preview: { place: 'Nelson', at: [-117.3, 49.5], zoom: 8.2 },
    ...HELLO_SOURCE,
    also: 'museum hot springs tour sights',
    read: helloBc('ATTRACTIONS'),
  },
  {
    id: 'rest',
    label: 'Road stops',
    icon: Binoculars,
    color: '#b8863b',
    description: 'Highway rest areas, with how many toilets each has and whether it stays open in winter.',
    shows: 'Provincial rest areas',
    preview: { place: 'Cariboo Highway', at: [-121.9, 52.2], zoom: 7 },
    source: 'BC Ministry of Transportation and Transit',
    updated: 'By the ministry, no set date',
    credit: 'DataBC, Open Government Licence – British Columbia',
    also: 'rest area washroom toilet',
    read: () =>
      readBcPlaces(
        'WHSE_IMAGERY_AND_BASE_MAPS.MOT_REST_AREAS_SP',
        ['REST_AREA_NAME', 'OPEN_YEAR_ROUND_IND', 'NUMBER_OF_TOILETS', 'TOILET_TYPE', 'GEOMETRY'],
        'OBJECTID',
        (row) => ({
          name: titled(text(row.REST_AREA_NAME)),
          detail: [
            Number(row.NUMBER_OF_TOILETS) > 0 &&
              `${row.NUMBER_OF_TOILETS} ${text(row.TOILET_TYPE).toLowerCase()} toilets`,
            /^y/i.test(text(row.OPEN_YEAR_ROUND_IND)) ? 'open all year' : 'closed in winter',
          ]
            .filter(Boolean)
            .join(' · '),
        }),
      ),
  },
  {
    id: 'shops',
    label: 'Shopping',
    icon: ShoppingBag,
    color: '#1fa3a3',
    description: 'Groceries, hardware and pharmacies to restock at.',
    shows: 'Grocery and other shops, once you zoom in',
    preview: { place: 'Kamloops', at: [-120.334, 50.675], zoom: 14.7 },
    ...TILE_SOURCE,
    also: 'grocery store supermarket hardware',
    tileClasses: ['grocery', 'shop', 'hardware', 'pharmacy', 'alcohol_shop'],
  },
  {
    id: 'cameras',
    label: 'Traffic cameras',
    icon: Cctv,
    color: '#8b8f98',
    description: 'See the road before you drive it. Pick one for its latest picture.',
    shows: 'Highway cameras, with the latest picture',
    preview: { place: 'Sea-to-Sky Highway', at: [-123.05, 49.85], zoom: 8.6 },
    source: 'DriveBC',
    updated: 'Pictures every 2 to 30 minutes',
    credit: 'DriveBC, Open Government Licence – British Columbia',
    also: 'webcam road condition',
    read: readCameras,
  },
  {
    id: 'stays',
    label: 'Overnight stays',
    icon: Hotel,
    color: '#8f6bdc',
    description: 'Hotels, lodges, cabins and private campgrounds listed by Destination BC.',
    shows: 'Places to stay under a roof, and some RV parks',
    preview: { place: 'Whistler', at: [-122.9, 50.2], zoom: 8.6 },
    ...HELLO_SOURCE,
    also: 'hotel motel lodge cabin accommodation',
    read: helloBc('ACCOMMODATIONS'),
  },
]

export const placeKind = (id: string | null | undefined) => PLACE_KINDS.find((kind) => kind.id === id)

const kept = new Map<string, Promise<PlaceRecord[]>>()
/** Every place of a kind, read once a page. A failed read is asked again next time. */
export function loadPlaces(kind: PlaceKind): Promise<PlaceRecord[]> {
  if (!kind.read) return Promise.resolve([])
  let read = kept.get(kind.id)
  if (!read) {
    read = kind.read().catch((error: unknown) => {
      kept.delete(kind.id)
      throw error
    })
    kept.set(kind.id, read)
  }
  return read
}

export type Bounds = readonly [west: number, south: number, east: number, north: number]
export const placesWithin = (places: readonly PlaceRecord[], [west, south, east, north]: Bounds) =>
  places.filter((p) => p.longitude >= west && p.longitude <= east && p.latitude >= south && p.latitude <= north)

export function searchKinds(query: string): PlaceKind[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return PLACE_KINDS.filter((kind) => {
    const said = `${kind.label} ${kind.shows} ${kind.also ?? ''}`.toLowerCase()
    return words.every((word) => said.includes(word))
  })
}
