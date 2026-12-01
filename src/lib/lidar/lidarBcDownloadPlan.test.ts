import { describe, expect, it } from 'vitest'
import type { Polygon } from 'geojson'
import type { TileOutline } from './lidarBcArea'
import { areaCoverage } from './lidarBcAreaCoverage'
import { downloadOptions, downloadPlan } from './lidarBcDownloadPlan'

const box = (west: number, south: number, east: number, north: number): Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ],
})
let nextId = 1
const tile = (geometry: Polygon, year: number, oper_name: string, extra: Partial<TileOutline['properties']> = {}) =>
  ({
    type: 'Feature',
    geometry,
    properties: {
      OBJECTID: nextId++,
      maptile: `t${nextId}`,
      year,
      oper_name,
      spacing: '1 metre',
      s3Url: 'https://x/y.tif',
      ...extra,
    },
  }) as TileOutline

// A block across two 1:2,500 squares. 2024 LidarBC flew the west square; 2019 NDMP flew both, and its
// 1:20,000 sheet also covers ground with no 2019 points.
const BLOCK = box(-121.6, 54.0, -121.55, 54.0125)
const WEST = box(-121.6, 54.0, -121.575, 54.0125)
const EAST = box(-121.575, 54.0, -121.55, 54.0125)
const SHEET = box(-121.6, 54.0, -121.4, 54.1)
const NEW = 'LidarBC Program'
const OLD = 'NDMP Floodplains 2019'

function coverage() {
  return areaCoverage(BLOCK, {
    products: [
      {
        productId: 'pointcloud',
        tiles: [
          tile(WEST, 2024, NEW, { density: 8 }),
          tile(WEST, 2019, OLD, { density: 8 }),
          tile(EAST, 2019, OLD, { density: 8 }),
        ],
        truncated: false,
      },
      { productId: 'dem2500', tiles: [tile(WEST, 2024, NEW)], truncated: false },
      { productId: 'dem20000', tiles: [tile(SHEET, 2019, OLD)], truncated: false },
    ],
    pointCloudsElsewhere: {},
  })
}

describe('which files to download', () => {
  it('takes the newest, finest files first and an older sheet only for the ground they leave', () => {
    const plan = downloadPlan(coverage(), 'dem')
    expect(plan.files.map((f) => `${f.row.productId} ${f.row.tile.properties.year}`)).toEqual([
      'dem2500 2024',
      'dem20000 2019',
    ])
    expect(plan.files[0].gainShare).toBeCloseTo(0.5, 2)
    expect(plan.files[1].gainShare).toBeCloseTo(0.5, 2)
    expect(plan.coveredShare).toBeCloseTo(1, 2)
  })

  it('leaves out a repeat flight in newest mode and keeps it for every survey', () => {
    expect(downloadPlan(coverage(), 'pointcloud').files).toHaveLength(2)
    expect(downloadPlan(coverage(), 'pointcloud').overlapSkipped).toHaveLength(1)
    expect(downloadPlan(coverage(), 'pointcloud', 'every').files).toHaveLength(3)
  })

  it('offers the recommended combination and each survey on each grid', () => {
    const options = downloadOptions(coverage(), 'dem')
    expect(options.map((o) => o.id)).toEqual(['best', `dem2500|2024|${NEW}`, `dem20000|2019|${OLD}`])
    const [best, newer, sheet] = options
    expect(best.recommended).toBe(true)
    expect(best.files).toHaveLength(2)
    expect(newer.coveredShare).toBeCloseTo(0.5, 2)
    expect(newer.detail).toBe('1 metre')
    // The sheet is listed over the whole block and can hold data over all of it here.
    expect(sheet.listedShare).toBeCloseTo(1, 2)
    expect(sheet.coveredShare).toBeCloseTo(1, 2)
    expect(sheet.bytes).toBe(604e6)
  })

  it('keeps an option whose files are all likely empty, with nothing to download', () => {
    const empty = areaCoverage(box(-121.5, 54.05, -121.49, 54.06), {
      products: [{ productId: 'dem20000', tiles: [tile(SHEET, 2019, OLD)], truncated: false }],
      pointCloudsElsewhere: { [`2019|${OLD}`]: true },
    })
    const options = downloadOptions(empty, 'dem')
    expect(options).toHaveLength(1)
    expect(options[0].files).toHaveLength(0)
    expect(options[0].emptySkipped).toHaveLength(1)
    expect(options[0].listedShare).toBeCloseTo(1, 2)
  })

  it('leaves out a file that only grazes the area, apart from the empty ones', () => {
    // A 2024 tile reaching 0.05% of the block (a strip 6 m wide along its east edge).
    const sliver = tile(box(-121.55003, 54.0, -121.525, 54.0125), 2024, NEW)
    const c = areaCoverage(BLOCK, {
      products: [{ productId: 'pointcloud', tiles: [tile(WEST, 2024, NEW, { density: 8 }), sliver], truncated: false }],
      pointCloudsElsewhere: {},
    })
    const plan = downloadPlan(c, 'pointcloud')
    expect(plan.files).toHaveLength(1)
    expect(plan.sliverSkipped).toHaveLength(1)
    expect(plan.emptySkipped).toHaveLength(0)
  })

  it('marks the one option the recommendation draws on, rather than listing it twice', () => {
    const c = areaCoverage(BLOCK, {
      products: [
        {
          productId: 'pointcloud',
          tiles: [tile(WEST, 2019, OLD, { density: 8 }), tile(EAST, 2019, OLD, { density: 8 })],
          truncated: false,
        },
        { productId: 'dem20000', tiles: [tile(SHEET, 2019, OLD)], truncated: false },
        { productId: 'dem2500', tiles: [tile(EAST, 2011, 'Old')], truncated: false },
      ],
      pointCloudsElsewhere: { '2011|Old': false },
    })
    const options = downloadOptions(c, 'dem')
    expect(options.map((o) => [o.id, o.recommended])).toEqual([
      [`dem20000|2019|${OLD}`, true],
      ['dem2500|2011|Old', false],
    ])
  })
})
