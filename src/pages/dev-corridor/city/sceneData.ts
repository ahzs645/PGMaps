/** The bounded, derived PG scene. Horizontal positions are metres east and south of origin.
 * Numeric attributes missing from a source stay null. Rendering scale is entirely separate. */
export type XY = [east: number, south: number]
export type Outline = XY[][]
type System = 'water' | 'sanitary' | 'storm'
export type Utility = System | 'transmission' | 'otherWater'
export type RoadKind = 'street' | 'rail' | 'trail'
export type PlaceKind = 'park' | 'transit' | 'art' | 'civic' | 'heritage' | 'recreation'

export interface CityBuilding {
  id: number
  rings: Outline
  at: XY
  name: string
  kind: string
  height: number | null
  ground: number | null
  area: number
  /** Matching assessment parcel. No assumption about the age of earlier structures. */
  year: number | null
  zone: string
}

export interface CityMain {
  id: number
  kind: System
  /** Water Main subtype from the City. Never inferred from diameter or age. */
  waterClass?: 'transmission' | 'distribution' | 'other'
  path: XY[]
  material: string
  year: number | null
  diameter: number | null
  /** Metres from the ground to the inside bottom of the pipe, at each end of `path`. Absent where the City has no
   * record that can be believed, which is every water main and nearly every storm drain. */
  depth?: [number, number]
}

export interface CityData {
  /** Completed permits at unambiguous current civic labels. */
  completions?: import('./completions').CompletionData
  asOf: string
  origin: [longitude: number, latitude: number]
  /** West, north, east, south in local frame. */
  bounds: [number, number, number, number]
  buildings: CityBuilding[]
  /** The earlier ODB edition loads only when comparing inventories. */
  archive?: CityBuilding[]
  mains: CityMain[]
  roads: { name: string; kind: RoadKind; path: XY[] }[]
  zones: { code: string; rings: Outline; at: XY }[]
  flood: { rings: Outline; at: XY; labels: number; riverHa: number }[]
  rivers: Outline[]
  parks: { name: string; rings: Outline; at: XY }[]
  lights: XY[]
  trees: { at: XY; species: string; height: number | null }[]
  places: { name: string; kind: PlaceKind; at: XY }[]
  addresses: { name: string; at: XY }[]
  /** Added by the matched public-places sheet on load. */
  bikeways?: import('./amenities').Bikeway[]
  /** Optional generalized inventory. Never part of the selectable places list. */
  fixtures?: import('./fixtures').FixtureSheet
}

/** The part of the city the tabletop's Downtown model draws, in a file of its own. */
export type CivicCentre = Pick<CityData, 'asOf' | 'buildings' | 'parks' | 'roads'>
