import { replayUrl } from '../replays'
import { loadCloudReplaySeries, MILTON_CLOUD_TIME } from '../imagery/cloudReplay'
import { fraserReplay, loadFraserFrames } from './fraser'
import dem from './milton-dem.json'
import { withRelief } from './relief'
import { pairedScan } from './pair'
import milton from './milton-radar.json'
import { withSurfaceFlow } from '../storm/surfaceFlow'
import { withTrails } from './cores'
import manifest from './el-reno.json'
import type { RadarGrid, RadarSelection, RadarVolume } from './types'

const demUrl = replayUrl('milton-dem.bin')
const miltonUrl = replayUrl('milton-radar.bin')
const archiveUrl = replayUrl('el-reno.bin')

export const radarReplay: RadarSelection = {
  kind: 'replay',
  site: manifest.site,
  title: 'El Reno, Oklahoma',
  times: manifest.frames.map((frame) => frame.time),
  source: 'https://registry.opendata.aws/noaa-nexrad/',
}
export const radarReplayStart = 4

export const miltonRadarReplay: RadarSelection = {
  kind: 'replay',
  site: milton.site,
  title: 'Hurricane Milton · Tampa Bay',
  times: milton.frames.map((frame) => frame.time),
  source: radarReplay.source,
}

export const radarReplays = [radarReplay, fraserReplay, miltonRadarReplay]
export function firstRadarIndex(selection: RadarSelection) {
  if (selection.kind !== 'replay') return selection.times.length - 1
  return selection.site === fraserReplay.site ? 3 : selection.site === milton.site ? 0 : radarReplayStart
}

// Census Gazetteer place internal points, Oklahoma, 2024.
// https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_gaz_place_40.txt
export const radarPlaces = [
  { name: 'El Reno', longitude: -97.961268, latitude: 35.541833 },
  { name: 'Oklahoma City', longitude: -97.513657, latitude: 35.467079 },
  { name: 'Minco', longitude: -97.951407, latitude: 35.315621 },
  { name: 'Hinton', longitude: -98.354723, latitude: 35.493227 },
  { name: 'Okarche', longitude: -97.975675, latitude: 35.724871 },
  { name: 'Yukon', longitude: -97.766172, latitude: 35.518409 },
  { name: 'Geary', longitude: -98.316976, latitude: 35.637076 },
  { name: 'Mustang', longitude: -97.72514, latitude: 35.391847 },
  { name: 'Piedmont', longitude: -97.753508, latitude: 35.674845 },
]

/** Reverse the two Level II generators. The binary contains a sequence of
 * delta-coded reflectivity grids and the lowest Doppler sweeps. */
async function decodeLevelII(response: Response, metadata: typeof manifest, label: string) {
  if (!response.ok || !response.body) throw new Error('Unable to load the ' + label + ' radar archive.')
  const { frames, source, site } = metadata
  const grid = metadata.grid as RadarGrid
  const plane = grid.width * grid.height
  const frameSize = plane * grid.depth
  const raw = new Response(response.body.pipeThrough(new DecompressionStream('gzip')))
  const bytes = new Uint8Array(await raw.arrayBuffer())
  const velocityOffset = frameSize * frames.length
  if (bytes.length !== velocityOffset + frames.length * plane * 2)
    throw new Error('Incomplete ' + label + ' radar archive.')
  const volumes = frames.map(({ filename, time, endTime, radar, elevations, velocity }, index) => {
    const data = bytes.subarray(index * frameSize, (index + 1) * frameSize)
    for (let i = plane; i < data.length; i++) data[i] += data[i - plane]
    const view = new DataView(bytes.buffer, velocityOffset + index * plane * 2, plane * 2)
    const speeds = new Int16Array(plane)
    for (let i = 0; i < plane; i++) speeds[i] = view.getInt16(i * 2, true)
    return {
      ...grid,
      velocity: { ...velocity, data: speeds },
      data,
      time,
      endTime,
      radar,
      elevations,
      site,
      sourceUrl: source + filename,
    }
  })
  return withTrails(volumes)
}

export const decodeReplay = (response: Response) => decodeLevelII(response, manifest, 'El Reno')
export const decodeMiltonRadar = (response: Response) => decodeLevelII(response, milton, 'Tampa')

let replay: Promise<RadarVolume[]> | undefined
let tampa: Promise<RadarVolume[]> | undefined
async function loadMiltonFrames() {
  tampa ??= withRelief(fetch(miltonUrl).then(decodeMiltonRadar), demUrl, dem).catch((error) => {
    tampa = undefined
    throw error
  })
  const [scans, grids] = await Promise.all([tampa, loadCloudReplaySeries(MILTON_CLOUD_TIME)])
  return scans.map((scan, index) => {
    const paired = grids.find((frame) => frame.time === milton.frames[index].cloudTime)
    if (!paired) throw new Error('The paired Milton cloud-top scan is unavailable.')
    return pairedScan(scan, paired, milton.antennaMetresASL)
  })
}

/** Load once per source so timeline seeks can directly pick another volume. */
export async function loadRadarFrames(selection: RadarSelection = radarReplay): Promise<RadarVolume[]> {
  if (selection.kind !== 'replay') {
    const { volumes, site, times } = selection
    if (
      !volumes ||
      volumes.length !== times.length ||
      volumes.some((volume, i) => volume.site !== site || volume.time !== times[i])
    ) {
      throw new Error('Selected radar volume is unavailable.')
    }
    return volumes
  }
  if (selection.site === fraserReplay.site) return loadFraserFrames()
  if (selection.site === milton.site) return loadMiltonFrames()
  if (selection.site !== radarReplay.site) throw new Error('Unknown radar replay.')
  replay ??= withSurfaceFlow('el-reno', fetch(archiveUrl).then(decodeReplay)).catch((error) => {
    replay = undefined
    throw error
  })
  return replay
}

export async function loadRadarVolume(
  index: number,
  signal?: AbortSignal,
  selection: RadarSelection = radarReplay,
): Promise<RadarVolume> {
  signal?.throwIfAborted()
  if (!Number.isInteger(index) || index < 0 || index >= selection.times.length) {
    throw new RangeError('Choose an available scan.')
  }
  const frames = await loadRadarFrames(selection)
  signal?.throwIfAborted()
  return frames[index]
}
