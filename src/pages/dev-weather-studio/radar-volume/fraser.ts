import { replayUrl } from '../replays'
import manifest from './fraser.json'
import dem from './fraser-dem.json'
import { withRelief } from './relief'
import type { RadarSelection, RadarVolume } from './types'

const archiveUrl = replayUrl('fraser.bin')
const demUrl = replayUrl('fraser-dem.bin')

export const fraserReplay: RadarSelection = {
  kind: 'replay',
  site: 'MRMS',
  title: 'Fraser Valley, BC',
  times: manifest.times,
  source: 'https://registry.opendata.aws/noaa-mrms-pds/',
}

const { levelsKm, width, height } = manifest
const plane = width * height
const frameSize = plane * levelsKm.length

// The renderer needs equally spaced voxels. Repeat the nearest observed
// altitude, including its masks, resolving an exact tie to the lower plane.
// Keep the native height for every readout and the outer half-cell edges.
const step = 0.25
const bottomKm = levelsKm[0] - step / 2
const topKm = levelsKm[levelsKm.length - 1] + step / 2
const depth = (topKm - bottomKm) / step
const sourceRows = Array.from({ length: depth }, (_, z) => {
  const km = levelsKm[0] + z * step
  return levelsKm.reduce((best, level, i) => (Math.abs(level - km) < Math.abs(levelsKm[best] - km) ? i : best), 0)
})
const sourceLevelsKm = sourceRows.map((row) => levelsKm[row])

/** Reverse scripts/weather-studio/fraser-radar.py before making the uniform 3D texture. */
async function decodeFraser(response: Response): Promise<RadarVolume[]> {
  if (!response.ok || !response.body) throw Error('Unable to load the Fraser Valley radar archive.')
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  if (bytes.length !== frameSize * manifest.times.length) throw Error('Incomplete Fraser Valley radar archive.')
  return manifest.times.map((time, index) => {
    const native = bytes.subarray(index * frameSize, (index + 1) * frameSize)
    for (let i = plane; i < native.length; i++) native[i] += native[i - plane]
    const data = new Uint8Array(plane * depth)
    for (const [z, row] of sourceRows.entries()) {
      data.set(native.subarray(row * plane, (row + 1) * plane), z * plane)
    }
    return {
      width,
      height,
      depth,
      bounds: manifest.bounds as RadarVolume['bounds'],
      datum: 'asl',
      bottomKm,
      topKm,
      sourceLevelsKm,
      data,
      time,
      site: fraserReplay.site,
      sourceUrl: fraserReplay.source,
    }
  })
}

let replay: Promise<RadarVolume[]> | undefined

/** Simultaneous map and 3D requests share a load. A later retry can recover from a failed fetch or decode. */
export function loadFraserFrames(): Promise<RadarVolume[]> {
  replay ??= withRelief(fetch(archiveUrl).then(decodeFraser), demUrl, dem).catch((error) => {
    replay = undefined
    throw error
  })
  return replay
}
