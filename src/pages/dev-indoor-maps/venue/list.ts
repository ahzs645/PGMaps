/** Everything `pack-venue.mjs` writes into `venue.json`, from the page's own files. */
import { fitCampus, original, pixel } from '../alignment'
import approaches from '../approaches.json'
import type { Campus } from '../campus'
import marks from '../campus-marks.json'
import paths from '../campus-paths.json'
import directory from '../campus-directory.json'
import { buildingNames } from '../campusLabels'
import { readMarks } from '../campusMarks'
import type { CampusPaths } from '../campusPaths'
import stats from '../campus-stats.bin'
import { readCampusStats } from '../campusStats'
import type { ApproachPacket } from '../entrances'
import { CAMPUS_ZONE } from '../openHours'
import numbers from '../model-numbers.json'
import { modelRooms, type NumberPacket } from '../modelNumbers'
import type { OfficePacket } from '../offices'
import edits from '../path-edits.json'
import type { PathEdits } from '../pathEditsFile'
import { readGraph } from '../routeGraph'
import trails from '../trails.json'
import { createWalking, type TrailPacket } from '../walking'
import { kioskCampus } from './kiosk'
import { venueClimbs, venuePlaces, type Venue } from './places'

/** The bearing on the ground of a line up the drawing. */
export function drawingUp(): number {
  const { forward } = fitCampus(original)
  const [[west, south], [east, north]] = [forward(pixel(0, 100)), forward(pixel(0, -100))]
  const across = (east - west) * Math.cos((south * Math.PI) / 180)
  return Math.round((Math.atan2(across, north - south) * 1800) / Math.PI) / 10
}

export function venueList(visitor: Campus, worker: string, sha256: string): Venue {
  const network = createWalking(
    trails as unknown as TrailPacket,
    paths as unknown as CampusPaths,
    approaches as unknown as ApproachPacket,
    edits as unknown as PathEdits,
  )
  const campus = kioskCampus(visitor, network)
  const packet = directory as unknown as OfficePacket
  const graph = readGraph(worker)
  return {
    format: 'pgmaps-venue',
    version: 1,
    id: 'unbc',
    name: 'UNBC Prince George',
    timeZone: CAMPUS_ZONE,
    directory: packet.retrieved,
    up: drawingUp(),
    buildings: { ...buildingNames },
    places: venuePlaces(
      { ...campus, modelRooms: modelRooms(numbers as unknown as NumberPacket, sha256, campus.directory) },
      { packet, marks: readMarks(marks), stats: readCampusStats(stats, visitor.manifest), graph },
    ),
    climbs: venueClimbs(graph),
  }
}
