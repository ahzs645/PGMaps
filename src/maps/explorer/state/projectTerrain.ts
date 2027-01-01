import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { readWithProgress, readFailure } from '@/lib/state/reads'
import { loadElevationGrid } from '@/lib/forestry/terrain/demLoader'
import { demTileRange } from '@pgmaps/geo-toolkit/terrain'
import type { Scene } from '@/lib/fieldNotes/scene'
import { rad } from '@/lib/fieldNotes/alignment'

type Request = { lng: number; lat: number; radius: number; eye: number; fov: number }
export function terrainRequest({ lng, lat, radius, eye, fov }: Request) {
  if (
    ![lng, lat, radius, eye, fov].every(Number.isFinite) ||
    Math.abs(lat) > 80 ||
    Math.abs(lng) > 180 ||
    ![5000, 25000, 90000].includes(radius) ||
    eye < 0.1 ||
    eye > 5000 ||
    fov < 1 ||
    fov > 175
  )
    throw Error('Check the location, camera height and lens angle.')
  const dx = radius / (6371008.8 * rad * Math.cos(lat * rad)),
    dy = radius / (6371008.8 * rad)
  if (Math.abs(lng) + dx >= 180) throw Error('Choose a smaller area away from the date line.')
  const bounds: [number, number, number, number] = [lng - dx, lat - dy, lng + dx, lat + dy]
  let zoom = radius === 5000 ? 13 : radius === 25000 ? 11 : 9
  let range = demTileRange(bounds, zoom)
  while (range.tileCount > 48) range = demTileRange(bounds, --zoom)
  return { dx, dy, range }
}
/** Store the sampled grid, not URLs to tiles that may disappear or expire in the field. */
export function buildProjectTerrain(request: Request, elevationAt: (lng: number, lat: number) => number): Scene {
  const { lng, lat, radius, eye, fov } = request
  const { dx, dy } = terrainRequest(request)
  const heights: (number | null)[] = []
  const half = 400,
    columns = 2 * half + 1
  for (let row = -half; row <= half; row++)
    for (let col = -half; col <= half; col++) {
      const z = elevationAt(lng + (dx * col) / half, lat + (dy * row) / half)
      heights.push(Number.isFinite(z) ? Math.round(z * 10) / 10 : null)
    }
  const ground = heights[half * (columns + 1)]
  if (ground == null) throw Error('Missing elevation at this point. Choose another viewpoint.')
  return {
    origin: { lng, lat },
    camera: { position: [0, 0, ground + eye], bearingDegrees: 0, pitchDegrees: 0, verticalFovDegrees: fov },
    terrain: { west: -radius, south: -radius, columns, rows: columns, spacing: radius / half, heights },
    openings: [],
  }
}
export const prepareTerrainAtom = toolRuntime
  .fn((request: Request) =>
    readWithProgress(async (signal, progress: (v: string) => void) => {
      const { range } = terrainRequest(request)
      const { grid, missingTileCount } = await loadElevationGrid({
        range,
        signal,
        onProgress: (done, count) => progress('Terrain tiles · ' + done + ' of ' + count),
      })
      if (signal.aborted) throw Error('Cancelled')
      if (missingTileCount)
        throw Error('Missing ' + missingTileCount + ' terrain tiles. Reconnect or try a smaller area.')
      return buildProjectTerrain(request, (x, y) => grid.elevationAt(x, y))
    }, readFailure),
  )
  .pipe(Atom.withLabel('explorer:prepare-terrain'))
