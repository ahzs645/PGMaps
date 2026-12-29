/** Shared addresses and drawing geometry. Both clients can read them without loading the map or route engine. */
export type Floor = 'B' | '1' | '2' | '3' | '4'
export type XY = [number, number]
export const levels = {
  '14-1': 'Lower',
  '14-2': 'Main',
  '14-3': 'Upper',
  '11-1': 'Level 1',
  '11-2': 'Level 2',
}
export type FacilityLevel = keyof typeof levels
export type Facility = '14' | '11'
/** A floor of the main building, or a level of the Sport Centre or the Forestry Laboratory. */
export type Storey = Floor | FacilityLevel
/** The developer drawing is never a visitor stop or part of a route. */
export type DisplayStorey = Storey | '5'
export type Venue = 'main' | Facility
/** Part of a trip on one floor: longitude, latitude and metres above the floor drawing's zero. */
export interface FloorLine {
  storey: Storey
  points: [number, number, number][]
}
