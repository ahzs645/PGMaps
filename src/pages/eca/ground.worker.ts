import { demTileRange } from '@pgmaps/geo-toolkit/terrain'
import { readBuiltRoads, readStreams, readTenureRoads, type Box } from '@/lib/forestry/roadAtlas'
import { loadElevationGrid } from '@/lib/forestry/terrain/demLoader'
import { shapeParts } from '@/lib/forestry/wfsReads'
import { clipShape, type Shape } from '@/lib/geo/albersOverlay'
import { measureHighGround, measureRoads, type GroundFigures } from './ground'

/** About 45 m to a pixel here: the high ground is measured on 50 m cells. */
const HEIGHT_ZOOM = 11

export interface GroundRequest {
  basin: Shape
  /** The past harvest and fire, clipped to the basin already. */
  rows: Shape[]
  /** The plan's cuts, wherever they are. */
  cuts: Shape[]
}

self.onmessage = async ({ data }: { data: { request: GroundRequest; readOn: string } }) => {
  const { request, readOn } = data
  const { basin, rows, cuts } = request
  try {
    const points = shapeParts(basin).flatMap(([ring]) => ring)
    const [lng, lat] = [points.map((p) => p[0]), points.map((p) => p[1])]
    const least = (v: number[]) => v.reduce((a, b) => Math.min(a, b))
    const most = (v: number[]) => v.reduce((a, b) => Math.max(a, b))
    const box: Box = [least(lng), least(lat), most(lng), most(lat)]
    const [atlas, tenure, streams, heights] = await Promise.all([
      readBuiltRoads(box, fetch),
      readTenureRoads(box, fetch),
      readStreams(box, fetch),
      loadElevationGrid({ range: demTileRange(box, HEIGHT_ZOOM, 200) }),
    ])
    const roads = measureRoads(
      basin,
      atlas.map((r) => r.line),
      tenure,
      streams,
    )
    const inBasin = cuts.map((cut) => clipShape(basin, cut) ?? cut)
    // A hole in the terrain would move the line, so the heights are whole or not used.
    const high = heights.missingTileCount
      ? null
      : measureHighGround(basin, [...rows, ...inBasin], (x, y) => heights.grid.elevationAt(x, y))
    const figures: GroundFigures = { roads, high, readOn }
    self.postMessage({ figures })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'The roads and streams could not be read.' })
  }
}
