/** Builds one floor after the other, as someone goes from one to the next. */
import approachesUrl from '../approaches.json?url'
import * as materials from '../buildingMaterials'
import pathsUrl from '../campus-paths.json?url'
import { closedDoors, closedFaces } from '../closedBuildings'
import cellsUrl from '../facility-cells.json?url'
import plansUrl from '../facility-floors.json?url'
import { venueOf, type Storey } from '../mapFloors'
import { readFacilityFloors } from '../roomAreas'
import type { IndoorFiles } from '../state/walk'
import trailsUrl from '../trails.json?url'
import { createWalking } from '../walking'
import { footholds, type Footholds } from './footing'
import { footprint, type Footprint } from './footprint'
import { indoorParts, indoorWays, outdoorsDrop, type Drawings, type IndoorWay } from './indoors'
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
  drop: number
  /** Where its rooms are, as the ground outdoors runs through some of them. */
  covered: Footprint
}
/** The files of the main buildings come once, before the first floor of them. */
export type IndoorAsk = { files: IndoorFiles } | { floor: Storey }
export type IndoorAnswer = { indoors: Indoors } | { error: string; floor?: Storey }

async function read() {
  const [trails, paths, approaches, plans, cells] = await Promise.all(
    [trailsUrl, pathsUrl, approachesUrl, plansUrl, cellsUrl].map(async (url) => {
      const response = await fetch(url)
      if (!response.ok) throw Error(`HTTP ${response.status}`)
      return response.json()
    }),
  )
  const network = createWalking(trails, paths, approaches)
  const levels = readFacilityFloors(plans, cells).buildings.flatMap(({ floors }) => floors)
  return { network, levels: Object.fromEntries(levels.map((level) => [level.id, level])) as Drawings }
}
const outside = read()
// A failure is told when a floor is asked for.
outside.catch(() => {})
let files: IndoorFiles | undefined

async function build(floor: Storey) {
  const venue = venueOf(floor)
  if (venue === 'main' && !files) throw Error('The floors are not here yet.')
  const { network, levels } = await outside
  const drawings = venue === 'main' ? files!.drawings : levels
  const closed = closedFaces(closedDoors(network), materials, venue)
  const parts = solids(indoorParts({ floor, drawings, closed }))
  const indoors: Indoors = {
    floor,
    hides: 'building-' + venue,
    parts,
    footholds: footholds(parts),
    ways: indoorWays(network, floor, files?.graph, drawings),
    drop: outdoorsDrop(floor),
    covered: footprint(parts.filter(({ id }) => id === 'floor' || id === 'ceiling')),
  }
  postMessage({ indoors } satisfies IndoorAnswer, { transfer: buffersOf(indoors) })
}
onmessage = ({ data }: MessageEvent<IndoorAsk>) => {
  if ('files' in data) files = data.files
  else
    build(data.floor).catch((error: unknown) => {
      console.error(error)
      postMessage({ error: 'This floor could not be built.', floor: data.floor } satisfies IndoorAnswer)
    })
}
