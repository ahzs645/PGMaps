/**
 * The port against flooded's own published numbers: its valley-confinement vignette runs
 * `fl_valley_confine()` on the 5 km Bulkley River reach bundled with the package (a 10 m DEM,
 * 800 × 648 cells, 50 stream segments) and prints the cells left after each step. The bundled data
 * (BC TRIM DEM, Freshwater Atlas, fwapg; Open Government Licence – British Columbia) is not copied
 * here: set FLOODED_REPO to a checkout of github.com/NewGraphEnvironment/flooded to run this.
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fromArrayBuffer } from 'geotiff'
import initSqlJs, { type SqlJsStatic } from 'sql.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { readGpkgFeatures, type WkbGeometry } from './testing/gpkgRead'
import { slopePercent, type GridPoint } from './grid'
import { valleyConfine, type VcaInput, type VcaStream } from './vca'

const repo = process.env.FLOODED_REPO
const testdata = repo ? path.join(repo, 'inst/testdata') : ''

/** Printed by flooded's vignette (https://www.newgraphenvironment.com/flooded/articles/valley-confinement.html). */
const PUBLISHED = {
  gentleSlope: 280_449,
  withinDistance: 277_943,
  costBelow: 110_827,
  flooded: 30_559,
  valley: 28_726,
  valleyHa: 287.3,
  withoutPrecip: 19_838,
  withWaterbodiesHa: 304.8,
  scenariosHa: { 2: 203.7, 4: 249.8, 6: 304.8 },
}

async function readTif(file: string) {
  const bytes = readFileSync(file)
  const tiff = await fromArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  const image = await tiff.getImage()
  const [values] = (await image.readRasters()) as unknown as [ArrayLike<number>]
  const nodata = image.getGDALNoData()
  const data = Float64Array.from(values, (v) => (v === nodata ? NaN : v))
  const [x0, y0] = image.getOrigin()
  const [res] = image.getResolution()
  return { data, width: image.getWidth(), height: image.getHeight(), x0, y0, cell: res }
}

let SQL: SqlJsStatic
let input: Omit<VcaInput, 'streams'>
let streams: VcaStream[]
let waterbodies: GridPoint[][][]
let slopeFile: Float64Array

describe.skipIf(!repo || !existsSync(testdata))("flooded's bundled Bulkley reach", () => {
  beforeAll(async () => {
    SQL = await initSqlJs({
      wasmBinary: new Uint8Array(
        readFileSync(new URL('../../../node_modules/sql.js/dist/sql-wasm.wasm', import.meta.url)),
      ).buffer,
    })
    const dem = await readTif(path.join(testdata, 'dem.tif'))
    slopeFile = (await readTif(path.join(testdata, 'slope.tif'))).data
    const toGrid = ([x, y]: [number, number]): GridPoint => [(x - dem.x0) / dem.cell, (dem.y0 - y) / dem.cell]
    const lines = (g: WkbGeometry): [number, number][][] =>
      g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []
    const polygons = (g: WkbGeometry): [number, number][][][] =>
      g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
    streams = readGpkgFeatures(SQL, readFileSync(path.join(testdata, 'streams.gpkg')), 'streams').flatMap((row) =>
      lines(row.geometry).map((line) => ({
        line: line.map(toGrid),
        upstreamAreaHa: row.upstream_area_ha as number,
        precipMm: row.map_upstream as number | null,
        channelWidthM: row.channel_width as number | null,
      })),
    )
    waterbodies = readGpkgFeatures(SQL, readFileSync(path.join(testdata, 'waterbodies.gpkg')), 'waterbodies').flatMap(
      (row) => polygons(row.geometry).map((rings) => rings.map((ring) => ring.map(toGrid))),
    )
    input = { dem: dem.data, width: dem.width, height: dem.height, cell: dem.cell }
  }, 120_000)

  it('derives the same slope as the bundled slope.tif', () => {
    const slope = slopePercent(input.dem, input)
    let worst = 0
    for (let i = 0; i < slope.length; i++)
      if (!Number.isNaN(slope[i]) && !Number.isNaN(slopeFile[i]))
        worst = Math.max(worst, Math.abs(slope[i] - slopeFile[i]))
    expect(worst).toBeLessThan(1e-3)
  }, 120_000)

  // Measured on 20 December 2026: 280 449 / 277 917 / 110 718 / 30 650 / 28 880 cells, 288.8 ha.
  // The slope step is exact. The distance step burns streams as GDAL does (Bresenham between cell
  // indices), 26 cells short; the cost step's −0.1 % and the flood step's +0.3 % are terra's cost
  // distance and GDAL's inverse-distance grid, written here from their documentation (terra is GPL
  // and was not read): interpolation nodes at cell centres; half-cell offsets moved the area by
  // −1.5 % to +2.3 %.
  it("keeps flooded's cell counts at each step", () => {
    const result = valleyConfine({ ...input, slope: slopeFile, streams })
    const near = (got: number, want: number, share: number) => expect(Math.abs(got - want) / want).toBeLessThan(share)
    expect(result.counts.gentleSlope).toBe(PUBLISHED.gentleSlope)
    near(result.counts.withinDistance, PUBLISHED.withinDistance, 0.005)
    near(result.counts.costBelow, PUBLISHED.costBelow, 0.01)
    near(result.counts.flooded, PUBLISHED.flooded, 0.02)
    near(result.counts.valley, PUBLISHED.valley, 0.02)
    near(result.areaHa, PUBLISHED.valleyHa, 0.02)
  }, 300_000)

  it('narrows without precipitation and widens with the waterbodies, as published', () => {
    const dry = valleyConfine({ ...input, slope: slopeFile, streams: streams.map((s) => ({ ...s, precipMm: null })) })
    const wet = valleyConfine({ ...input, slope: slopeFile, streams, waterbodies })
    expect(Math.abs(dry.counts.valley - PUBLISHED.withoutPrecip) / PUBLISHED.withoutPrecip).toBeLessThan(0.03)
    expect(Math.abs(wet.areaHa - PUBLISHED.withWaterbodiesHa) / PUBLISHED.withWaterbodiesHa).toBeLessThan(0.02)
  }, 300_000)

  it('gives the three flood levels close to the published areas', () => {
    for (const [ff, ha] of Object.entries(PUBLISHED.scenariosHa)) {
      const got = valleyConfine(
        { ...input, slope: slopeFile, streams, waterbodies },
        { floodFactor: Number(ff) },
      ).areaHa
      expect(Math.abs(got - ha) / ha).toBeLessThan(0.03)
    }
  }, 600_000)
})
