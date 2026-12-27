/** The venue package's own module, with the data its planner needs inside it. Bundled by `pack-venue.mjs`. */
import approaches from '../approaches.json'
import type { Campus } from '../campus'
import paths from '../campus-paths.json'
import type { CampusPaths } from '../campusPaths'
import stats from '../campus-stats.bin'
import { readStatsPacket } from '../campusStats'
import type { ApproachPacket } from '../entrances'
import edits from '../path-edits.json'
import type { PathEdits } from '../pathEditsFile'
import obstacles from '../route-obstacles.json'
import { stepMap } from '../stepMap'
import trails from '../trails.json'
import { createWalking, type TrailPacket } from '../walking'
import { kioskCampus, kioskVenue, kioskWorker } from './kiosk'

export * from './kiosk'

export function openVenue(campus: Campus, worker: { url: string; text: string }) {
  if (campus.version !== 2 || campus.manifest.id !== 'unbc') throw Error('Unsupported campus viewer.')
  return kioskVenue({
    campus: kioskCampus(
      campus,
      createWalking(
        trails as unknown as TrailPacket,
        paths as unknown as CampusPaths,
        approaches as unknown as ApproachPacket,
        edits as unknown as PathEdits,
      ),
    ),
    worker: kioskWorker(worker.url, worker.text),
    stepMap: stepMap(readStatsPacket(stats, campus.manifest), obstacles as Parameters<typeof stepMap>[1]),
  })
}
