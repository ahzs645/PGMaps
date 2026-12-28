import { ArrowUpDown, Footprints, MapPin } from 'lucide-react'
import { floorName, type Campus, type Floor } from '../campus'
import placement from '../floor-placement.json'
import routeChecks from '../route-checks.json'
import { hallPlace } from '../hallSpots'
import { findModelRooms, isStairNumber, placeDescription, type ModelRoom } from '../modelNumbers'
import { placeKey, placeNumber, type OfficePlace } from '../offices'
import type { XY } from '../walking'
import { textMatches, type Check, type Problem, type SearchItem } from './registry'
import type { EditorStep } from './steps'

// Rooms, stairs and lifts, which no step edits, for the search and Check the map. No DOM.

export type CampusContext = {
  campus: Pick<Campus, 'directory'> & { modelRooms: ModelRoom[] }
  goTo: (step: EditorStep, options?: { reveal: boolean }) => void
  /** Chooses a room and shows it. */
  onPlace: (place: OfficePlace) => void
  /** Shows a place on a floor. */
  onLook: (floor: Floor, at: XY) => void
}

type Lift = { name: string; stops: { floor: Floor; at: XY; unsure: boolean }[] }
/** Every lift with the floors it is drawn on, lowest first. */
export const campusLifts: readonly Lift[] = (() => {
  const lifts = new Map<string, Lift>()
  for (const floor of ['B', '1', '2', '3', '4'] as const)
    for (const [name, x, , z, unsure] of placement.main[floor].lifts as [string, number, number, number, number][]) {
      const lift = lifts.get(name) ?? { name, stops: [] }
      lift.stops.push({ floor, at: [x, z], unsure: !!unsure })
      lifts.set(name, lift)
    }
  return [...lifts.values()].sort((a, b) => a.name.localeCompare(b.name))
})()
const floorsOf = ({ stops }: Lift) => stops.map(({ floor }) => floorName(floor)).join(', ')

const LIMIT = 8
export function searchCampusParts({ campus, goTo, onPlace, onLook }: CampusContext, query: string): SearchItem[] {
  const item = (place: OfficePlace, kind: string): SearchItem => ({
    id: placeKey(place),
    kind,
    name: placeNumber(place),
    detail: [
      'floor' in place && floorName(place.floor as Floor),
      'number' in place || 'key' in place ? placeDescription(place, !!hallPlace(placeNumber(place))) : '',
    ]
      .filter(Boolean)
      .join(' · '),
    icon: kind === 'Stairs' ? Footprints : MapPin,
    open: () => {
      goTo('offices')
      onPlace(place)
    },
  })
  const listed = campus.directory.search(query, 40)
  const stairs = listed.filter((place) => isStairNumber(place.name))
  const rooms = [...listed.filter((place) => !isStairNumber(place.name)), ...findModelRooms(campus.modelRooms, query)]
  return [
    ...rooms.slice(0, LIMIT).map((place) => item(place, 'Rooms')),
    ...campusLifts
      .filter((lift) => textMatches(lift.name + ' lift elevator', query))
      .slice(0, LIMIT)
      .map(
        (lift): SearchItem => ({
          id: lift.name,
          kind: 'Lifts',
          name: lift.name,
          detail: floorsOf(lift),
          icon: ArrowUpDown,
          open: () => {
            goTo('offices')
            onLook(lift.stops[0].floor, lift.stops[0].at)
          },
        }),
      ),
    ...stairs.slice(0, LIMIT).map((place) => item(place, 'Stairs')),
  ]
}

type RouteCheck = {
  kind: 'sill' | 'passage' | 'ramp'
  id: string
  floor: Floor
  at: XY
  near: string
  mm?: number
  grade?: number
}
/** What the packaged directions are unsure of indoors. Trips go this way without a word to visitors. */
const onTheWay: { kind: RouteCheck['kind']; title: string; explain: string }[] = [
  {
    kind: 'sill',
    title: 'Raised door sills to measure',
    explain:
      'The model draws a sill at these doors, nearly always the same 50 mm, so it is likely the door’s stock part and not a measurement. Directions use the doors and only “Step and clearance checks” avoids them. Measure the real step.',
  },
  {
    kind: 'passage',
    title: 'Ways through to confirm',
    explain: 'Directions pass through these rooms to reach others. See whether people can walk through.',
  },
  {
    kind: 'ramp',
    title: 'Ramps to measure',
    explain: 'The model makes these steeper than 1 in 12 (8.3%). Measure the slope, the width and both landings.',
  },
]
const said = ({ mm, grade }: RouteCheck) => (mm ? mm + ' mm on the model · ' : grade ? grade + '% on the model · ' : '')

export function campusChecks({ goTo, onLook }: Pick<CampusContext, 'goTo' | 'onLook'>): Check[] {
  return [
    {
      id: 'lifts-unsure',
      title: 'Lifts to confirm on site',
      explain:
        'The drawings do not settle where these stop or open, so the map marks them in amber. Someone has to look before that can change.',
      run: () =>
        campusLifts.flatMap((lift): Problem[] => {
          const stops = lift.stops.filter(({ unsure }) => unsure)
          return stops.length
            ? [
                {
                  id: lift.name,
                  name: lift.name,
                  message: stops.map(({ floor }) => floorName(floor)).join(', '),
                  show: () => {
                    goTo('offices', { reveal: false })
                    onLook(stops[0].floor, stops[0].at)
                  },
                },
              ]
            : []
        }),
    },
    ...onTheWay.map(
      ({ kind, title, explain }): Check => ({
        id: 'route-' + kind,
        title,
        explain,
        run: () =>
          (routeChecks as RouteCheck[])
            .filter((row) => row.kind === kind)
            .map(
              (row): Problem => ({
                id: row.id,
                name: (kind === 'sill' ? 'Door by ' : kind === 'ramp' ? 'Ramp by ' : 'Through ') + row.near,
                message: said(row) + floorName(row.floor),
                show: () => {
                  goTo('offices', { reveal: false })
                  onLook(row.floor, row.at)
                },
              }),
            ),
      }),
    ),
  ]
}
