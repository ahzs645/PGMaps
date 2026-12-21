/** PG field check. Never give the model served widths, fish determinations or crew widths. */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { terrainNetwork } from '../../../src/lib/watershed/terrainScreen'
import { snapPourPoint } from '../../../src/lib/watershed/catchments'
import { screenStream } from '../../../src/lib/watershed/streamScreen'
import { parseFwaWidthSegment, widthEstimateAt } from '../../../src/lib/watershed/modelledWidth'
import type { Coordinate, SurfaceGrid } from '../../../src/lib/watershed/surfaceGrid'

const [input, out] = process.argv.slice(2)
const read = (file: string) => JSON.parse(readFileSync(join(input, file + '.json'), 'utf8'))
const rows = []
type Site = { id: number; survey: string | null; point: Coordinate; xy: Coordinate; width: number }
for (const { maptile: tile, year } of read('tiles')) {
  const { sites, ...meta }: Omit<SurfaceGrid, 'values'> & { sites: Site[] } = read(tile + '.grid')
  const bytes = readFileSync(join(input, tile + '.f32'))
  const grid = {
    ...meta,
    values: Float64Array.from(new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)),
  }
  const net = terrainNetwork(grid)
  const lines = (read(tile).features as unknown[])
    .map(parseFwaWidthSegment)
    .filter((s) => s !== null)
    .map((s) => ({ ...s, channelWidthM: null, channelWidthSource: null }))
  for (const site of sites) {
    const nearest = widthEstimateAt(site.point, lines)
    const mm = nearest?.segment.mapUpstreamMm ?? undefined
    const area = nearest?.segment.upstreamAreaHa ?? undefined
    let snap
    try {
      snap = snapPourPoint(grid, net.directions, net.accumulation, site.xy, 30)
    } catch (err) {
      if (!(err instanceof Error && err.message.includes('No supported flow cell'))) throw err
    }
    const catchment = snap && net.read(snap.cell)
    const estimate = (ha?: number) => screenStream({ reach: { upstreamAreaHa: ha, mapUpstreamMm: mm } })
    const fwa = estimate(area),
      dem = estimate(catchment?.areaHa)
    const field = screenStream({
      assessment: {
        fish: 'unresolved',
        communityWatershed: 'unresolved',
        channelWidthM: site.width,
        widthBasis: 'field',
      },
    })
    rows.push({
      tile,
      year,
      id: site.id,
      survey: site.survey,
      fieldM: site.width,
      field: field.alternatives?.ifFishOrWatershed,
      segment: nearest?.segment.linearFeatureId,
      distanceM: nearest?.distanceM,
      mm,
      fwaHa: area,
      fwaM: fwa.widthM,
      fwa: fwa.alternatives?.ifFishOrWatershed,
      near: fwa.nearEdgesM.length > 0,
      snapM: snap?.distanceM,
      demHa: catchment?.areaHa,
      limited: catchment?.limited,
      demM: dem.widthM,
      dem: dem.alternatives?.ifFishOrWatershed,
    })
  }
  console.log(tile, rows.length)
}
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'sites.json'), JSON.stringify(rows, null, 2))
