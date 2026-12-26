/** Builds one floor of the main buildings after the other, as someone goes from one to the next. */
import approachesUrl from '../approaches.json?url'
import * as materials from '../buildingMaterials'
import type { Floor } from '../campus'
import pathsUrl from '../campus-paths.json?url'
import { closedDoors, closedFaces } from '../closedBuildings'
import type { IndoorFiles } from '../state/walk'
import trailsUrl from '../trails.json?url'
import { createWalking } from '../walking'
import { footholds, type Footholds } from './footing'
import { footprint, type Footprint } from './footprint'
import { indoorParts, indoorWays, outdoorsDrop, type IndoorWay } from './indoors'
import { solids, type Solid } from './solid'
import { buffersOf } from './world'

/** One floor as the page draws it and walks on it. */
export interface Indoors {
  floor: Floor
  parts: Solid[]
  footholds: Footholds
  ways: IndoorWay[]
  /** How far the outdoors goes down for someone on this floor, whose drawing has its own height. */
  drop: number
  /** Where its rooms are, as the ground outdoors runs through some of them. */
  covered: Footprint
}
/** The files come once, first. */
export type IndoorAsk = { files: IndoorFiles } | { floor: Floor }
export type IndoorAnswer = { indoors: Indoors } | { error: string; floor?: Floor }

async function read() {
  const [trails, paths, approaches] = await Promise.all(
    [trailsUrl, pathsUrl, approachesUrl].map(async (url) => {
      const response = await fetch(url)
      if (!response.ok) throw Error(`HTTP ${response.status}`)
      return response.json()
    }),
  )
  const network = createWalking(trails, paths, approaches)
  return { network, closed: closedFaces(closedDoors(network), materials) }
}
const outside = read()
// A failure is told when a floor is asked for.
outside.catch(() => {})
let files: IndoorFiles | undefined

async function build(floor: Floor) {
  if (!files) throw Error('The floors are not here yet.')
  const { network, closed } = await outside
  const parts = solids(indoorParts({ floor, drawings: files.drawings, closed }))
  const indoors: Indoors = {
    floor,
    parts,
    footholds: footholds(parts),
    ways: indoorWays(network, floor, files.graph, files.drawings),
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
