import { describe, expect, it } from 'vitest'
import { hillshadeRgba, slopeClassRgba } from '@/lib/forestry/blockSheet/classedRasters'
import { SLOPE_CLASSES, SLOPE_STEEP_OVERLAY } from '@/lib/forestry/blockSheet/styles'
import { sourceValueRange, type ReadDeps, type TiffFile, type TiffImage } from './read'
import { hexRgb, styleColor, styleLegend } from './style'
import {
  bareEarthRgba,
  elevationRgba,
  elevationStyle,
  RELIEF_AMBIENT,
  TERRAIN_SLOPE_STYLE,
  terrainKind,
  terrainLegend,
  terrainLookFor,
  terrainRgba,
  terrainStyle,
  windowCellM,
  windowGrid,
} from './terrain'
import type { RasterSource } from './types'
import type { RasterWindow } from './window'

/** A BC Albers (EPSG:3153) window near Prince George, 1 m cells, heights from `z(col, row)`. */
function albersWindow(size: number, z: (col: number, row: number) => number, cell = 1): RasterWindow {
  const data = new Float32Array(size * size)
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) data[row * size + col] = z(col, row)
  return {
    epsg: 3153,
    corner: [1_210_000, 1_010_000],
    cell: [cell, -cell],
    width: size,
    height: size,
    data,
    nodata: -9999,
    overview: 0,
    sources: ['bem.tif'],
  }
}

const source = (unit: string, style = terrainStyle('elevation', [600, 900])): RasterSource => ({
  id: 'my:bem',
  label: 'bem.tif',
  theme: 'terrain',
  detail: 'Your own source',
  page: 'https://pgmaps.ahmadjalil.com/',
  credit: 'bem.tif',
  licence: 'As its owner licenses it',
  access: { kind: 'files' },
  values: { unit, type: 'float32' },
  style,
})

const pixel = (rgba: ArrayLike<number>, i: number) => Array.from({ length: 4 }, (_, k) => rgba[i * 4 + k])

describe('terrain sources', () => {
  it('tells a bare earth, a hillshade and a slope apart by their unit', () => {
    expect(terrainKind(source('m'))).toBe('elevation')
    expect(terrainKind(source('shade'))).toBe('hillshade')
    expect(terrainKind(source('%'))).toBe('slope')
    expect(terrainKind({ ...source('m'), theme: 'canopy-height' })).toBeNull()
    // Only a bare earth has looks; anything else keeps its own colours.
    expect(terrainLookFor(source('m'), 'slope')).toBe('slope')
    expect(terrainLookFor(source('m'), 'own')).toBe('relief')
    expect(terrainLookFor(source('%'), 'relief')).toBe('own')
  })

  it("splits the sheet's last slope class at its 95 % overlay", () => {
    const last = SLOPE_CLASSES[SLOPE_CLASSES.length - 1]
    expect(styleColor(TERRAIN_SLOPE_STYLE, 20)).toBeNull()
    expect(styleColor(TERRAIN_SLOPE_STYLE, 25)).toBe(SLOPE_CLASSES[1].color)
    expect(styleColor(TERRAIN_SLOPE_STYLE, 90)).toBe(last.color)
    expect(styleColor(TERRAIN_SLOPE_STYLE, 96)).toBe(SLOPE_STEEP_OVERLAY.color)
    expect(styleLegend(TERRAIN_SLOPE_STYLE, '%').map((r) => r.label)).toEqual([
      '20 - 30 %',
      '30 - 35 %',
      '35 - 40 %',
      '40 - 50 %',
      '50 - 60 %',
      '60 - 85 %',
      '85 - 95 %',
      '95 + %',
    ])
    expect(terrainLegend(source('m'), 'slope')?.unit).toBe('%')
    expect(terrainLegend(source('m'), 'hillshade')).toBeNull()
    expect(terrainLegend(source('m'), 'relief')?.style).toEqual(elevationStyle(600, 900))
  })
})

describe('drawing a bare earth', () => {
  it('measures cells in metres on the ground and keeps no data missing', () => {
    const window = albersWindow(4, (col) => (col === 0 ? -9999 : 700))
    const grid = windowGrid(window)
    expect(Number.isNaN(grid.values[0])).toBe(true)
    expect(grid.values[1]).toBe(700)
    expect([...grid.cellSizeM]).toEqual([1, 1, 1, 1])
    expect(windowCellM({ ...window, cell: [8, -8] })).toBe(8)
  })

  it("classes a 25 % slope in the sheet's 20–30 % colour, at the sheet's opacity", () => {
    const window = albersWindow(5, (col) => 700 + 0.25 * col)
    const rgba = terrainRgba(window, source('m'), 'slope', source('m').style!)
    expect(pixel(rgba, 12)).toEqual([...hexRgb(SLOPE_CLASSES[1].color!), 216])
  })

  it('keeps flat ground its own colour and lights a slope facing the sun', () => {
    const style = elevationStyle(600, 900)
    const level = albersWindow(5, () => 750)
    const flat = terrainRgba(level, source('m'), 'relief', style)
    expect(pixel(flat, 12)).toEqual(pixel(elevationRgba(windowGrid(level), style), 12))
    // Within the colour table's step of the ramp's own colour.
    const ramp = hexRgb(styleColor(style, 750)!)
    for (let k = 0; k < 3; k++) expect(Math.abs(flat[12 * 4 + k] - ramp[k])).toBeLessThanOrEqual(1)
    // Rising to the east faces west (toward the north-west sun); rising to the west faces east, away from it.
    const lit = terrainRgba(
      albersWindow(5, (col) => 750 + col),
      source('m'),
      'relief',
      style,
    )
    const dark = terrainRgba(
      albersWindow(5, (col) => 750 - col),
      source('m'),
      'relief',
      style,
    )
    expect(lit[12 * 4]).toBeGreaterThan(dark[12 * 4])
    expect(dark[12 * 4]).toBeGreaterThanOrEqual(Math.floor(RELIEF_AMBIENT * flat[12 * 4] * 0.9))
  })

  it("never leaves ground below the ramp's range clear: its ends are clamped", () => {
    const style = elevationStyle(600, 900)
    const rgba = terrainRgba(
      albersWindow(3, () => 450),
      source('m'),
      'relief',
      style,
    )
    expect(pixel(rgba, 4)).toEqual([...hexRgb(style.colors[0]), 255])
  })

  it('draws a hillshade grey, flat ground at the sheet’s grey 180', () => {
    const rgba = terrainRgba(
      albersWindow(3, () => 700),
      source('m'),
      'hillshade',
      source('m').style!,
    )
    expect(pixel(rgba, 4)).toEqual([180, 180, 180, 255])
  })

  it("shades and classes exactly as the block sheet's functions, in one pass", () => {
    // Rough ground with holes: every gradient branch (both neighbours, one, none) is taken.
    const window = albersWindow(64, (col, row) =>
      (col * 7 + row * 3) % 11 === 0 ? -9999 : 700 + 40 * Math.sin(col / 5) * Math.cos(row / 7) + ((col * row) % 13),
    )
    const grid = windowGrid(window)
    const fast = bareEarthRgba(grid, 'hillshade'),
      sheet = hillshadeRgba(grid)
    let worst = 0
    for (let i = 0; i < fast.length; i++) worst = Math.max(worst, Math.abs(fast[i] - sheet[i]))
    expect(worst).toBeLessThanOrEqual(1)
    const slope = bareEarthRgba(grid, 'slope'),
      sheetSlope = slopeClassRgba(grid)
    let differing = 0
    for (let i = 0; i < slope.length; i += 4)
      if (slope[i + 3] !== sheetSlope[i + 3] || slope[i] !== sheetSlope[i]) differing++
    expect(differing).toBe(0)
  })

  it('draws a slope file in its own classes', () => {
    const slope = source('%', terrainStyle('slope'))
    const window = { ...albersWindow(2, () => 0), data: Float32Array.from([10, 25, 90, 120]) }
    const rgba = terrainRgba(window, slope, terrainLookFor(slope, 'relief'), slope.style!)
    expect(pixel(rgba, 0)[3]).toBe(0)
    expect(pixel(rgba, 1)).toEqual([...hexRgb(SLOPE_CLASSES[1].color!), 255])
    expect(pixel(rgba, 3)).toEqual([0, 0, 0, 255])
  })
})

describe('a file’s range of values', () => {
  /** A one-image stand-in whose coarsest overview holds `cells`. */
  function tiff(cells: number[], size: number, nodata: number | null): TiffFile {
    const image = (factor: number): TiffImage => ({
      getWidth: () => size / factor,
      getHeight: () => size / factor,
      getOrigin: () => [1_210_000, 1_010_000],
      getResolution: () => [1, -1],
      getGeoKeys: () => ({ ProjectedCSTypeGeoKey: 3153, GTRasterTypeGeoKey: 1 }),
      getGDALNoData: () => nodata,
      getSamplesPerPixel: () => 1,
      fileDirectory: factor === 1 ? {} : { NewSubfileType: 1 },
      readRasters: async () => Float32Array.from(cells),
    })
    const images = [image(1), image(size / Math.sqrt(cells.length))]
    return { getImageCount: async () => images.length, getImage: async (i) => images[i] }
  }
  const deps = (file: TiffFile): ReadDeps => ({
    fetch,
    openUrl: async () => file,
    openFile: async () => file,
    decodeLerc: async () => ({ pixels: [], mask: null }),
  })

  it('reads the 1st to 99th percentile of the coarsest overview, leaving out no data', async () => {
    const cells = Array.from({ length: 10_000 }, (_, i) => (i < 100 ? -9999 : 600 + (i % 300)))
    const range = await sourceValueRange(
      { ...source('m'), access: { kind: 'cog', url: 'https://x/bem.tif' } },
      deps(tiff(cells, 10_000, -9999)),
    )
    expect(range).toEqual([603, 897])
  })

  it('gives no range for a file holding nothing but no data', async () => {
    const range = await sourceValueRange(
      { ...source('m'), access: { kind: 'files' } },
      deps(tiff([NaN, NaN, NaN, NaN], 4, null)),
      [Object.assign(new Blob([]), { name: 'bem.tif' })],
    )
    expect(range).toBeNull()
  })
})
