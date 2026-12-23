import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import initSqlJs from 'sql.js'
import shp from 'shpjs'
import { describe, expect, it } from 'vitest'
import { crsProjection, type LonLatBounds } from '@/lib/rasterSources/window'
import {
  albersGrid,
  BC_ALBERS,
  emptyGrid,
  exportContours,
  exportSpacings,
  placeTile,
  planExport,
  type ExportSource,
} from './groundExport'
import { contourGeoPackage, contourLayer, contourShapefile } from './groundExportFiles'
import { FROM, TILE, tileAt } from './groundTile'

const VIEW: LonLatBounds = [-122.87, 53.98, -122.85, 53.99]

/** Ground that rises 1 m for every `run` cells eastward; LiDAR west of `edge`, general elevation east of it. */
function slope(source: ExportSource, run = 10, edge = Infinity) {
  const plan = planExport(VIEW, source)!
  const grid = emptyGrid(plan)
  for (const [x, y] of plan.tiles) {
    const heights = new Float32Array(TILE * TILE)
    const from = new Uint8Array(TILE * TILE)
    for (let i = 0; i < heights.length; i++) {
      const c = x * TILE + (i % TILE) - grid.left
      heights[i] = 700 + (c + 0.5) / run
      from[i] = c < edge ? FROM.lidar : FROM.general
    }
    placeTile(grid, { heights, from }, x, y)
  }
  return { plan, grid }
}

describe('planning an export', () => {
  it('reads a small view at its finest and a wide one more coarsely', () => {
    expect(planExport(VIEW, 'best')!.z).toBe(16)
    expect(planExport(VIEW, 'general')!.z).toBe(14)
    expect(planExport([-123, 53.9, -122.8, 54], 'best')!.z).toBeLessThan(16)
  })
  it('refuses a view too wide for LiDAR that general elevation can still cover', () => {
    const wide: LonLatBounds = [-124, 53.5, -122, 54.5]
    expect(planExport(wide, 'best')).toBeNull()
    expect(planExport(wide, 'general')).not.toBeNull()
    expect(planExport([-140, 48, -114, 60], 'general')).toBeNull()
  })
  it('offers no spacing closer than the ground holds', () => {
    expect(exportSpacings(16, 'lidar')[0]).toBe(1)
    expect(exportSpacings(13, 'best')[0]).toBe(5)
    expect(exportSpacings(14, 'general')[0]).toBe(10)
  })
})

describe('contours for a GIS', () => {
  it('draws each height once, whole across the tiles, where that height is', () => {
    const { plan, grid } = slope('best')
    expect(plan.tiles.length).toBeGreaterThan(1)
    const found = exportContours(grid, 'best', 5)
    for (const { elevation, lines } of found) {
      expect(lines).toHaveLength(1)
      const line = lines[0]
      // A straight line keeps only its ends, north and south edge.
      expect(line).toHaveLength(4)
      const column = tileAt(line[0], line[1], plan.z)[0] * TILE - grid.left
      expect(column).toBeCloseTo((elevation - 700) * 10, 1)
      expect(Math.abs(line[1] - line[3])).toBeGreaterThan(0.0099)
    }
    expect(found.map((f) => f.elevation)).toContain(705)
  })
  it('says which ground a line came from, and keeps general lines 10 m apart', () => {
    const { grid } = slope('best', 10, 400)
    const mixed = exportContours(grid, 'best', 5)
    expect(mixed.filter((f) => f.lidar).every((f) => f.elevation < 740)).toBe(true)
    expect(mixed.filter((f) => f.lidar).some((f) => f.elevation === 705)).toBe(true)
    const general = mixed.filter((f) => !f.lidar)
    expect(general.length).toBeGreaterThan(0)
    expect(general.every((f) => f.elevation >= 740 && f.elevation % 10 === 0)).toBe(true)
    expect(exportContours(grid, 'lidar', 5).every((f) => f.lidar)).toBe(true)
  })
  it('leaves out a speck smaller than a cell', () => {
    const grid = emptyGrid(planExport(VIEW, 'best')!)
    grid.heights.fill(9.99)
    grid.from.fill(FROM.lidar)
    // Two cells touching at a corner, where the ground only just reaches 10 m.
    grid.heights[20 * grid.width + 20] = grid.heights[21 * grid.width + 21] = 10.0101
    expect(exportContours(grid, 'best', 10)).toEqual([])
    // A knoll a few cells wide is a real one.
    for (let r = 40; r < 46; r++) for (let c = 40; c < 46; c++) grid.heights[r * grid.width + c] = 12
    expect(exportContours(grid, 'best', 10)[0].lines).toHaveLength(1)
  })
  it('takes a line with a great many corners', () => {
    const plan = planExport(VIEW, 'best')!
    const grid = emptyGrid(plan)
    // One line that winds up and down the whole view.
    for (let i = 0; i < grid.heights.length; i++) {
      const [c, r] = [i % grid.width, Math.floor(i / grid.width)]
      const wall = Math.floor(c / 4) % 2 ? r > 4 : r < grid.height - 5
      grid.heights[i] = c % 4 < 2 && wall ? 11 : 9
      grid.from[i] = FROM.lidar
    }
    const corners = exportContours(grid, 'best', 10)
      .flatMap((f) => f.lines)
      .reduce((n, l) => n + l.length / 2, 0)
    expect(corners).toBeGreaterThan(1000)
  })
})

describe('the files', () => {
  const { grid } = slope('best', 10, 400)
  const layer = contourLayer(exportContours(grid, 'best', 5), 'best')

  it('writes a zipped shapefile a reader opens in place, with its heights', async () => {
    const zip = contourShapefile(layer)
    expect(Object.keys(unzipSync(zip)).sort()).toEqual(
      ['README.txt', 'contours.cpg', 'contours.dbf', 'contours.prj', 'contours.shp', 'contours.shx'].sort(),
    )
    const read = (await shp(zip.slice().buffer)) as GeoJSON.FeatureCollection<GeoJSON.LineString>
    expect(read.features).toHaveLength(layer.features.length)
    const first = read.features.find((f) => f.properties!.ELEV_M === 725)!
    expect(first.properties).toMatchObject({ MAJOR: 1, INTERVAL_M: 5, SOURCE: 'LiDAR' })
    expect(first.geometry.coordinates[0][0]).toBeGreaterThan(VIEW[0])
    expect(first.geometry.coordinates[0][0]).toBeLessThan(VIEW[2])
  })
  it('writes a GeoPackage whose lines carry their height', async () => {
    const SQL = await initSqlJs({
      wasmBinary: readFileSync(new URL('../../../node_modules/sql.js/dist/sql-wasm.wasm', import.meta.url)) as never,
    })
    const db = new SQL.Database(contourGeoPackage(layer, SQL))
    expect(db.exec('SELECT count(*) FROM contours')[0].values[0][0]).toBe(layer.features.length)
    expect(db.exec("SELECT z FROM gpkg_geometry_columns WHERE table_name = 'contours'")[0].values[0][0]).toBe(1)
    expect(db.exec('SELECT DISTINCT source FROM contours ORDER BY source')[0].values.flat()).toEqual([
      'General',
      'LiDAR',
    ])
    db.close()
  })
  it('puts the ground on a BC Albers grid with every height in its place', () => {
    const raster = albersGrid(grid, 'best')
    expect(raster.cell).toBe(1.5)
    const [c, r] = [Math.floor(raster.width / 2), Math.floor(raster.height / 2)]
    const [lng, lat] = crsProjection(BC_ALBERS).inverse([
      raster.west + (c + 0.5) * raster.cell,
      raster.north - (r + 0.5) * raster.cell,
    ])
    const column = tileAt(lng, lat, grid.z)[0] * TILE - grid.left
    expect(raster.values[r * raster.width + c]).toBeCloseTo(700 + column / 10, 2)
    expect(albersGrid(grid, 'lidar').values.filter(Number.isNaN).length).toBeGreaterThan(
      raster.values.filter(Number.isNaN).length,
    )
  })
})
