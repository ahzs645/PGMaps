/** Diagnostic only. Take the section on the mapped line nearest the sample station, with no upstream shift. */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readCrossingChannel } from '../../../src/lib/watershed/channelSection'
import { parseFwaWidthSegment } from '../../../src/lib/watershed/modelledWidth'
import { screenStream } from '../../../src/lib/watershed/streamScreen'
import { sampleBilinear, type Coordinate, type SurfaceGrid } from '../../../src/lib/watershed/surfaceGrid'
import { roadProjection } from '../../../src/pages/dev-forestry-roads/terrain'
const [input, out] = process.argv.slice(2)
const read = (file: string) => JSON.parse(readFileSync(join(input, file + '.json'), 'utf8'))
const rows = []
const projection = roadProjection(3157)
const paired: { id: number; segment?: number; field: string; fieldM: number }[] = JSON.parse(
  readFileSync(join(out, 'sites.json'), 'utf8'),
)
for (const { maptile: tile } of read('tiles')) {
  const { sites, ...meta }: Omit<SurfaceGrid, 'values'> & { sites: { id: number; point: Coordinate }[] } = read(
    tile + '.grid',
  )
  const bytes = readFileSync(join(input, tile + '.f32'))
  const grid = {
    ...meta,
    values: Float64Array.from(new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)),
  }
  const terrain = {
    elevationAt: (lon: number, lat: number) => {
      const [x, y] = projection.forward([lon, lat])
      return sampleBilinear(grid, x, y)
    },
  }
  const lines = (read(tile).features as unknown[]).map(parseFwaWidthSegment)
  for (const site of sites) {
    const sample = paired.find((s) => s.id === site.id)
    if (!sample?.segment) continue
    const line = lines.find((s) => s?.linearFeatureId === sample.segment)!.line
    const reading = readCrossingChannel({
      terrain,
      streamLine: line,
      crossing: site.point,
      cellSizeM: 1,
      upstreamM: 0,
    })?.reading
    const width = reading?.widthM ?? undefined
    const band = screenStream({ reach: { channelWidthM: width } }).alternatives?.ifFishOrWatershed
    rows.push({
      id: site.id,
      tile,
      width,
      band,
      usable: reading?.usable,
      field: sample.field,
      fieldM: sample.fieldM,
      reason: reading?.reason,
    })
  }
}
console.log(
  'paired, bench found, matching band, usable',
  rows.length,
  rows.filter((r) => r.width).length,
  rows.filter((r) => r.band === r.field).length,
  rows.filter((r) => r.usable).length,
)
writeFileSync(join(out, 'sections.json'), JSON.stringify(rows, null, 2))
