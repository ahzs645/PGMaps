import { distinct, list, oneOf, strictObject, text } from '@/lib/jsonGuards'
import type { CityData, PlaceKind, XY } from '../sceneData'

const parks = 'City park inventory'
const parking = {
  kind: 'civic',
  source: 'City of Prince George parking guide',
  note: 'Check posted restrictions and current prices before parking. Monthly rates exclude taxes. Space availability is unknown.',
} as const
const seasonal = 'Park facilities can close for the season. Check opening times and access with the City.'
export const AMENITIES = {
  fountain: { kind: 'civic', label: 'Drinking fountain', source: parks, note: seasonal },
  bikeRack: { kind: 'recreation', label: 'Bike rack', source: parks },
  lookout: { kind: 'recreation', label: 'Lookout', source: parks },
  launch: { kind: 'recreation', label: 'Boat launch', source: parks },
  washroom: { kind: 'civic', label: 'Washroom', source: parks, note: seasonal },
  outhouse: { kind: 'civic', label: 'Outhouse', source: parks, note: seasonal },
  shelter: { kind: 'recreation', label: 'Park shelter', source: parks },
  gazebo: { kind: 'recreation', label: 'Gazebo', source: parks },
  heritage: {
    kind: 'heritage',
    label: 'Heritage',
    source: 'City heritage register',
    note: 'The marker identifies the site. A register listing alone does not guarantee permanent protection or public access.',
  },
  charging: {
    kind: 'civic',
    label: 'EV charging',
    source: 'NLR Alternative Fuel Stations',
    note: 'Prices and current charger availability are unknown.',
  },
  signal: {
    kind: 'civic',
    label: 'Traffic signal',
    source: 'City transportation inventory',
    note: 'The marker shows a signalized intersection. Current signal phases are unknown.',
  },
  parking: { ...parking, label: 'Parking lot' },
  parkade: { ...parking, label: 'Parkade' },
  art: { kind: 'art', label: 'Public art', source: 'City public art inventory' },
  transit: {
    kind: 'transit',
    label: 'Bus stop',
    source: 'City of Prince George stops · BC Transit routes',
    note: 'The list covers the full schedule period. Service varies by day. Check BC Transit for departures and accessibility.',
  },
} as const satisfies Record<string, { kind: PlaceKind; label: string; source: string; note?: string }>
export const BIKEWAYS = {
  lane: 'Bike lane',
  shared: 'Shared lane',
  shoulder: 'Paved shoulder',
  connector: 'Active transportation connector',
} as const

export type Place = CityData['places'][number]
export type AmenityKind = keyof typeof AMENITIES
export type Amenity = Place & { amenity: AmenityKind; facts: [string, string][] }
export type Bikeway = { name: string; kind: keyof typeof BIKEWAYS; path: XY[] }
export type AmenitySheet = Pick<CityData, 'origin' | 'bounds' | 'asOf'> & {
  places: Omit<Amenity, 'kind'>[]
  bikeways: Omit<Bikeway, 'name'>[]
}

export const isAmenity = (place: Place): place is Amenity => 'amenity' in place && 'facts' in place

// Use the actual Prince George calendar day, independent of the historical building and solar controls.
function transitNote(place: Amenity, today?: string) {
  const schedule = place.facts.find(([key]) => key === 'Schedule')?.[1]
  const [first, last] = schedule?.split(' to ') ?? []
  if (today && first && last) {
    if (today > last)
      return 'This schedule has expired. Routes are shown for historical context. Check BC Transit for current service.'
    if (today < first) return 'This schedule starts on ' + first + '. Check BC Transit for current service.'
  }
  return AMENITIES.transit.note
}

export function placeDetails(
  place: Place,
  today?: string,
): { source: string; rows: [string, string][]; note?: string } {
  if (!isAmenity(place)) return { source: 'City public places', rows: [['Type', place.kind]] }
  const metadata = AMENITIES[place.amenity]
  return {
    source: metadata.source,
    rows: [['Type', metadata.label], ...place.facts],
    note: place.amenity === 'transit' ? transitNote(place, today) : 'note' in metadata ? metadata.note : undefined,
  }
}

const categories = Object.keys(AMENITIES) as AmenityKind[]
const bikewayKinds = Object.keys(BIKEWAYS) as Bikeway['kind'][]
const keyOf = ({ kind, name, at }: Place) => JSON.stringify([kind, name, at])

/** Parse the separate asset inside the scene read. Preserve place indices used in shared views. */
export function withAmenities(data: CityData, value: unknown): CityData & { bikeways: Bikeway[] } {
  const sheet = strictObject(value, 'City amenities', ['origin', 'bounds', 'asOf', 'places', 'bikeways'])
  const matches = (actual: unknown, frame: number[]) =>
    list(actual, 'Scene frame', frame.length, frame.length).every((n, i) => n === frame[i])
  if (sheet.asOf !== data.asOf || !matches(sheet.origin, data.origin) || !matches(sheet.bounds, data.bounds)) {
    throw Error('The city and amenities files do not match. Please reload the scene.')
  }

  const point = (raw: unknown): XY => {
    const [x, z] = list(raw, 'Location', 2, 2)
    const [west, north, east, south] = data.bounds
    if (typeof x === 'number' && typeof z === 'number' && x >= west && z >= north && x <= east && z <= south) {
      return [x, z]
    }
    throw Error('Location outside the city frame.')
  }
  const existing = new Set(data.places.map(keyOf))
  const additions: Amenity[] = []
  const details = new Map<string, Amenity>()
  for (const raw of list(sheet.places, 'Amenities', 1000, 1)) {
    const row = strictObject(raw, 'Amenity', ['name', 'at', 'amenity', 'facts'])
    const amenity = oneOf(row.amenity, 'Amenity type', categories)
    const facts = list(row.facts, 'Details', 24).map((pair): [string, string] => {
      const [k, v] = list(pair, 'Detail', 2, 2)
      return [text(k, 'Detail name', 40), text(v, 'Detail value')]
    })
    distinct(
      facts.map(([k]) => k),
      'Duplicate amenity detail.',
    )
    const place = { name: text(row.name, 'Place'), at: point(row.at), kind: AMENITIES[amenity].kind, amenity, facts }
    if (amenity === 'art' || amenity === 'transit' || amenity === 'parkade') {
      const key = keyOf(place)
      if (!existing.has(key)) throw Error('Place details do not match the city file.')
      if (details.has(key)) throw Error('Duplicate city place details.')
      // A distinct title keeps the parking record searchable beside its building.
      details.set(key, amenity === 'parkade' ? { ...place, name: 'Parking · ' + place.name } : place)
    } else additions.push(place)
  }
  distinct(additions.map(keyOf), 'Duplicate amenity.')
  const places = data.places.map((place) => details.get(keyOf(place)) ?? place)
  const bikeways = list(sheet.bikeways, 'Bikeways', 500, 1).map((raw): Bikeway => {
    const row = strictObject(raw, 'Bikeway', ['kind', 'path'])
    const kind = oneOf(row.kind, 'Bikeway type', bikewayKinds)
    const path = list(row.path, 'Bikeway segment', 5000, 2).map(point)
    if (path.some(([x, z], i) => i > 0 && x === path[i - 1][0] && z === path[i - 1][1])) {
      throw Error('Repeated point in bikeway segment.')
    }
    return { name: BIKEWAYS[kind], kind, path }
  })
  return { ...data, places: [...places, ...additions], bikeways }
}
