import { isAmenity, AMENITIES, type AmenityKind, type Place } from './amenities'

/** A place belongs to exactly one map category. The same keys drive visibility, picking, search and links. */
export const placeCategories = {
  places: {
    label: 'Landmarks',
    colour: '#def3fe',
    description: 'Parks, civic facilities, recreation and landmark labels',
  },
  art: { label: 'Public art', colour: '#ffacbb', description: 'Art installations from the City parks inventory' },
  heritage: { label: 'Heritage', colour: '#fcd076', description: 'Selected listings on the City heritage register' },
  stops: {
    label: 'Bus stops',
    colour: '#5cc8ff',
    description: 'City stop facilities and dated BC Transit routes',
  },
  charging: { label: 'EV charging', colour: '#77e09d', description: 'Public locations in the NLR inventory' },
  fountains: { label: 'Drinking fountains', colour: '#6cede9', description: 'Seasonal park amenities' },
  washrooms: { label: 'Washrooms', colour: '#bda1fd', description: 'Washrooms and outhouses in parks' },
  signals: { label: 'Traffic signals', colour: '#f89663', description: 'Signalized junctions, without signal phases' },
  parking: {
    label: 'Parking',
    colour: '#a9bfff',
    description: 'Selected city lots and parkades, with published rates where available',
  },
  parkFacilities: {
    label: 'Other amenities',
    colour: '#c0db88',
    description: 'Racks, lookouts, boat launches, gazebos and shelters',
  },
} as const
export type PlaceCategory = keyof typeof placeCategories
export const placeKeys = Object.keys(placeCategories) as PlaceCategory[]
const category: Record<AmenityKind, PlaceCategory> = {
  art: 'art',
  transit: 'stops',
  signal: 'signals',
  parking: 'parking',
  parkade: 'parking',
  charging: 'charging',
  heritage: 'heritage',
  fountain: 'fountains',
  washroom: 'washrooms',
  outhouse: 'washrooms',
  bikeRack: 'parkFacilities',
  lookout: 'parkFacilities',
  launch: 'parkFacilities',
  shelter: 'parkFacilities',
  gazebo: 'parkFacilities',
}

export function placeLayer(p: Place): PlaceCategory {
  if (isAmenity(p)) return category[p.amenity]
  return p.kind === 'art' ? 'art' : p.kind === 'transit' ? 'stops' : p.kind === 'heritage' ? 'heritage' : 'places'
}
export function placeLabel(p: Place) {
  if (!isAmenity(p)) return p.kind
  const label = AMENITIES[p.amenity].label
  if (p.amenity === 'transit') {
    const routes = p.facts.filter(([key]) => key.startsWith('Route ')).map(([key]) => key.slice(6))
    if (routes.length) return label + ' · ' + (routes.length === 1 ? 'Route ' : 'Routes ') + routes.join(', ')
  }
  return label
}
