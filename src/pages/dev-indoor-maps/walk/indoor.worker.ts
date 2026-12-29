/** Builds one floor after the other, as someone goes from one to the next. */
import approachesUrl from '../approaches.json?url'
import * as materials from '../buildingMaterials'
import pathsUrl from '../campus-paths.json?url'
import { closedFaces, floorDoors } from '../closedBuildings'
import type { WallDoor } from '../exteriorDoors'
import cellsUrl from '../facility-cells.json?url'
import { venueOf, type Storey } from '../mapFloors'
import { readFacilityFloors } from '../visitorFloors'
import type { IndoorFiles } from '../state/walk'
import windowsUrl from '../room-windows.json?url'
import trailsUrl from '../trails.json?url'
import { createWalking } from '../walking'
import { footholds, type Footholds } from './footing'
import { roomsOf, type Footprint } from './footprint'
import { indoorParts, indoorWays, type Drawings, type IndoorWay } from './indoors'
import { dropOf } from './dropOf'
import type { CampusLines } from './lines'
import type { OutdoorsDrop } from './outdoorsDrop'
import type { RoomWindows } from './roomWindows'
import { solids, type Solid } from './solid'
import { buffersOf } from './world'

/** One floor as the page draws it and walks on it. */
export interface Indoors {
  floor: Storey
  /** The outdoors' own model of the building, which has no openings. */
  hides: string
  parts: Solid[]
  footholds: Footholds
  ways: IndoorWay[]
  /** How far the outdoors goes down for someone on this floor, whose drawing has its own height. */
  drop: OutdoorsDrop
  /** Where its rooms are, as the ground outdoors runs through some of them. */
  covered: Footprint
}
/** The files of the main buildings come once, before the first floor of them. */
export type IndoorAsk = { files: IndoorFiles } | { floor: Storey; lines?: boolean }
/** The lines come after the floor, which does not wait for them. */
export type IndoorAnswer =
  | { indoors: Indoors }
  | { lines: CampusLines; floor: Storey }
  | { error: string; floor?: Storey }

async function read() {
  const [trails, paths, approaches, cells, inner] = await Promise.all(
    [trailsUrl, pathsUrl, approachesUrl, cellsUrl, windowsUrl].map(async (url) => {
      const response = await fetch(url)
      if (!response.ok) throw Error(`HTTP ${response.status}`)
      return response.json()
    }),
  )
  const network = createWalking(trails, paths, approaches)
  const levels = readFacilityFloors(cells).buildings.flatMap(({ floors }) => floors)
  return {
    network,
    inner: inner as RoomWindows,
    levels: Object.fromEntries(levels.map((level) => [level.id, level])) as Drawings,
  }
}
const outside = read()
// A failure is told when a floor is asked for.
outside.catch(() => {})
let files: IndoorFiles | undefined

async function build(floor: Storey, lines?: boolean) {
  const venue = venueOf(floor)
  if (venue === 'main' && !files) throw Error('The floors are not here yet.')
  const { network, levels, inner } = await outside
  const drawings = venue === 'main' ? files!.drawings : levels
  const doors = floorDoors(network)
  const closed = closedFaces(doors, materials, venue)
  const drawn = indoorParts({ floor, drawings, closed, doors: JSON.parse(doors) as WallDoor[], inner })
  const parts = solids(drawn)
  const indoors: Indoors = {
    floor,
    hides: 'building-' + venue,
    parts,
    footholds: footholds(parts),
    ways: indoorWays(network, floor, files?.graph, drawings),
    drop: dropOf(network, floor),
    covered: roomsOf(parts),
  }
  postMessage({ indoors } satisfies IndoorAnswer, { transfer: buffersOf(indoors) })
  if (!lines) return
  const { indoorLines } = await import('./lines')
  const own = indoorLines(drawn)
  postMessage({ lines: own, floor } satisfies IndoorAnswer, { transfer: buffersOf(own) })
}
onmessage = ({ data }: MessageEvent<IndoorAsk>) => {
  if ('files' in data) files = data.files
  else
    build(data.floor, data.lines).catch((error: unknown) => {
      console.error(error)
      postMessage({ error: 'This floor could not be built.', floor: data.floor } satisfies IndoorAnswer)
    })
}
