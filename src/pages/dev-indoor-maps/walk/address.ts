/** Where the first-person view opens, and how the address says so. No DOM. */

import type { Storey } from '../mapFloors'

export interface Spot {
  lng: number
  lat: number
  /** Degrees clockwise from north. */
  bearing: number
  /** A floor of a building. Without it the spot is outdoors. */
  floor?: Storey
  /** Metres over that floor, as in the rows of a theatre, which have other rooms under them. */
  up?: number
}
export const spots: readonly (Spot & { id: string; name: string })[] = [
  { id: 'agora', name: 'Agora court', lng: -122.8135, lat: 53.89247, bearing: 350 },
  { id: 'bus-loop', name: 'Bus loop', lng: -122.81372, lat: 53.89112, bearing: 345 },
  { id: 'library', name: 'Library', lng: -122.81265, lat: 53.8924, bearing: 300 },
  { id: 'building-10', name: 'Building 10', lng: -122.81372, lat: 53.89408, bearing: 330 },
  { id: 'sport', name: 'Northern Sport Centre', lng: -122.81358, lat: 53.88899, bearing: 125 },
  { id: 'residences', name: 'Residences', lng: -122.8168, lat: 53.8913, bearing: 330 },
  { id: 'garden', name: 'David Douglas Botanical Garden', lng: -122.81195, lat: 53.8927, bearing: 80 },
  { id: 'new-garden', name: 'Khasdzoon Yusk’ut Botanical Garden', lng: -122.81705, lat: 53.89025, bearing: 140 },
  { id: 'student-street', name: 'Student Street, inside', lng: -122.813884, lat: 53.892819, bearing: 345, floor: '1' },
  { id: 'winter-garden', name: 'Winter Garden, inside', lng: -122.813981, lat: 53.892401, bearing: 215, floor: '1' },
  { id: 'theatre', name: 'Canfor Theatre, inside', lng: -122.814203, lat: 53.891832, bearing: 338, floor: '2' },
  { id: 'hall-10', name: 'Building 10 atrium, inside', lng: -122.813883, lat: 53.894382, bearing: 345, floor: '1' },
  { id: 'hall-09', name: 'Student Commons, inside', lng: -122.81333, lat: 53.893687, bearing: 75, floor: '1' },
  { id: 'hall-03', name: 'Building 03 atrium, inside', lng: -122.813172, lat: 53.891762, bearing: 165, floor: '2' },
]

export const floors: readonly Storey[] = ['B', '1', '2', '3', '4', '11-1', '11-2', '14-1', '14-2', '14-3']
const isFloor = (text: string | undefined): text is Storey => (floors as readonly string[]).includes(text ?? '')

/** `at=lng,lat,bearing`, and `,floor` for one indoors with `,up` for one who stands higher or lower than it. Anything else opens at the first of `spots`. */
export function readSpot(at: string | null): Spot {
  const parts = (at ?? '').split(',')
  const [lng, lat, bearing = 0] = parts.slice(0, 3).map(Number)
  const up = Number(parts[4])
  return at &&
    [lng, lat, bearing].every(Number.isFinite) &&
    Math.abs(lng + 122.814) < 0.02 &&
    Math.abs(lat - 53.893) < 0.02
    ? { lng, lat, bearing, ...(isFloor(parts[3]) && { floor: parts[3], ...(Math.abs(up) < 12 && up && { up }) }) }
    : spots[0]
}
export const spotAddress = ({ lng, lat, bearing, floor, up = 0 }: Spot) =>
  [
    lng.toFixed(6),
    lat.toFixed(6),
    Math.round(bearing),
    ...(floor ? [floor] : []),
    ...(floor && Math.abs(up) > 0.3 ? [up.toFixed(1)] : []),
  ].join()
