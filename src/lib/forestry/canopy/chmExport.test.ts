import { describe, expect, it } from 'vitest'
import { fromArrayBuffer, writeArrayBuffer } from 'geotiff'
import { CANOPY_HEIGHT_CLASSES } from '@/lib/forestry/blockSheet/styles'
import {
  chmColourMap,
  chmExportBounds,
  chmExportLevel,
  chmExportReadme,
  chmFileStem,
  chmGeoTiffMetadata,
  chmQgisStyle,
  chmWindowSize,
  clipCanopyGrid,
  CHM_EXPORT_NODATA,
  CHM_EXPORT_MAX_PIXELS,
} from './chmExport'
import { mercatorLonLat, type CanopyGrid } from './metaChm'
import {
  canopyClassColors,
  canopyClassesWith,
  canopyPaletteParam,
  CANOPY_SHEET_COLORS,
  DEFAULT_CANOPY_COLOURING,
  parseCanopyColouring,
  parseCanopyPalette,
  sampleRamp,
} from './canopyColouring'

/** A 10 × 10 window at full resolution (zoom 25) near Prince George, every cell 20 m tall. */
function grid(): CanopyGrid {
  const zoom = 25
  const x0 = 8_120_000,
    y0 = 10_600_000
  return { zoom, x0, y0, width: 10, height: 10, data: new Uint8Array(100).fill(20), cellM: 0.7, sources: [] }
}
/** The lon/lat of grid cell coordinates (x right, y down, cells from the window's corner). */
const at = (g: CanopyGrid, x: number, y: number) => mercatorLonLat(g.x0 + x, g.y0 + y, g.zoom)

describe('clipCanopyGrid', () => {
  it('keeps the cells whose centres a polygon holds and marks the rest no-data', () => {
    const g = grid()
    // Cells 2–5 across and 3–6 down: the ring runs along cell edges 2..6 and 3..7.
    const ring = [at(g, 2, 3), at(g, 6, 3), at(g, 6, 7), at(g, 2, 7), at(g, 2, 3)]
    const { cells } = clipCanopyGrid(g, { type: 'Polygon', coordinates: [ring] })
    expect(cells).toBe(16)
    expect(g.data[3 * 10 + 2]).toBe(20)
    expect(g.data[6 * 10 + 5]).toBe(20)
    expect(g.data[3 * 10 + 1]).toBe(CHM_EXPORT_NODATA)
    expect(g.data[7 * 10 + 2]).toBe(CHM_EXPORT_NODATA)
  })

  it('leaves a hole out', () => {
    const g = grid()
    const outer = [at(g, 0, 0), at(g, 10, 0), at(g, 10, 10), at(g, 0, 10), at(g, 0, 0)]
    const hole = [at(g, 4, 4), at(g, 6, 4), at(g, 6, 6), at(g, 4, 6), at(g, 4, 4)]
    const { cells } = clipCanopyGrid(g, { type: 'Polygon', coordinates: [outer, hole] })
    expect(cells).toBe(96)
    expect(g.data[4 * 10 + 4]).toBe(CHM_EXPORT_NODATA)
    expect(g.data[0]).toBe(20)
  })

  it('keeps a corridor either side of a line', () => {
    const g = grid()
    // A line along row 5's centre; a buffer of 2 cells (1.4 m) keeps rows 3–7.
    const line = [at(g, 0, 5.5), at(g, 10, 5.5)]
    const { cells } = clipCanopyGrid(g, { type: 'Corridor', line, bufferM: 1.4 })
    expect(cells).toBe(50)
    expect(g.data[3 * 10]).toBe(20)
    expect(g.data[7 * 10 + 9]).toBe(20)
    expect(g.data[2 * 10]).toBe(CHM_EXPORT_NODATA)
    expect(g.data[8 * 10]).toBe(CHM_EXPORT_NODATA)
  })
})

describe('chmExportLevel', () => {
  it('reads a block at full resolution and a large area from an overview', () => {
    const block = chmExportBounds({
      type: 'Polygon',
      coordinates: [
        [
          [-122.8, 53.9],
          [-122.79, 53.9],
          [-122.79, 53.91],
          [-122.8, 53.9],
        ],
      ],
    })
    expect(chmExportLevel(block)).toMatchObject({ overview: 0 })
    const district: [number, number, number, number] = [-123.5, 53.5, -122.5, 54.2]
    const level = chmExportLevel(district)!
    expect(level.overview).toBeGreaterThan(0)
    expect(level.width * level.height).toBeLessThanOrEqual(CHM_EXPORT_MAX_PIXELS)
    expect(
      chmWindowSize(district, level.overview - 1).width * chmWindowSize(district, level.overview - 1).height,
    ).toBeGreaterThan(CHM_EXPORT_MAX_PIXELS)
    expect(chmExportLevel([-130, 49, -114, 60])).toBeNull()
  })

  it('widens a corridor by its buffer', () => {
    const [w, s, e, n] = chmExportBounds({ type: 'Corridor', line: [[-122.8, 53.9]], bufferM: 100 })
    expect((n - s) * 111_320).toBeCloseTo(200, 0)
    expect(e - w).toBeGreaterThan(n - s)
  })
})

describe('the GeoTIFF', () => {
  it('places the cells on EPSG:3857 with the no-data value', async () => {
    const g = grid()
    g.data[0] = 7
    const bytes = writeArrayBuffer(g.data, chmGeoTiffMetadata(g)) as ArrayBuffer
    const image = await (await fromArrayBuffer(bytes)).getImage()
    expect(image.getWidth()).toBe(10)
    expect(image.getGeoKeys().ProjectedCSTypeGeoKey).toBe(3857)
    expect(image.getGDALNoData()).toBe(CHM_EXPORT_NODATA)
    const [x0, , , y1] = image.getBoundingBox()
    const [lon, lat] = at(g, 0, 0)
    // Back to lon/lat from the file's own corner.
    const R = 6378137
    expect((x0 / R) * (180 / Math.PI)).toBeCloseTo(lon, 9)
    expect((2 * Math.atan(Math.exp(y1 / R)) - Math.PI / 2) * (180 / Math.PI)).toBeCloseTo(lat, 9)
    const [values] = (await image.readRasters()) as unknown as Uint8Array[]
    expect(values[0]).toBe(7)
    expect(values[99]).toBe(20)
  })
})

describe('the colour files', () => {
  it('colours every drawn height in its class, as the plan does', () => {
    const clr = chmColourMap(CANOPY_HEIGHT_CLASSES).trim().split('\r\n')
    // 0–5 are clear; 6–254 are drawn.
    expect(clr[0]).toBe('6 255 127 127')
    expect(clr.find((line) => line.startsWith('10 '))).toBe('10 255 127 127')
    expect(clr.find((line) => line.startsWith('11 '))).toBe('11 76 230 0')
    expect(clr.at(-1)).toBe('254 0 0 0')
    expect(clr).toHaveLength(249)
  })

  it('writes a QGIS discrete style at each class upper bound', () => {
    const qml = chmQgisStyle(CANOPY_HEIGHT_CLASSES)
    expect(qml).toContain('colorRampType="DISCRETE"')
    expect(qml).toContain('<item alpha="0" value="5" label="&lt; 5 m (clear)"')
    expect(qml).toContain('<item alpha="255" value="10" label="5–10 m" color="#ff7f7f"/>')
    expect(qml).toContain('<item alpha="255" value="254" label="40 + m" color="#000000"/>')
  })

  it('names files safely and states the source', () => {
    expect(chmFileStem('Block 12/ä (part 2)')).toBe('chm-v2_Block-12-a-part-2')
    expect(chmFileStem('***')).toBe('chm-v2_area')
    const readme = chmExportReadme(
      [
        {
          stem: 'chm-v2_A',
          name: 'A',
          width: 10,
          height: 10,
          cellSizeM: [0.7, 0.7],
          overview: 0,
          cells: 100,
          imagery: '2018',
        },
      ],
      { classesNote: 'Block sheet classes.' },
    )
    expect(readme).toContain('CC BY 4.0')
    expect(readme).toContain('255 is no data')
    expect(readme).toContain('(full resolution)')
  })
})

describe('canopy colouring', () => {
  it('keeps the sheet classes by default and recolours them from a ramp', () => {
    const ramps = (id: string) => (id === 'greys' ? ['#000000', '#ffffff'] : undefined)
    expect(canopyClassColors(DEFAULT_CANOPY_COLOURING, ramps)).toEqual(CANOPY_SHEET_COLORS)
    const greys = canopyClassColors({ ramp: 'greys' }, ramps)
    expect(greys[0]).toBe('#000000')
    expect(greys.at(-1)).toBe('#ffffff')
    expect(canopyClassColors({ ramp: 'greys', reverse: true }, ramps)[0]).toBe('#ffffff')
    expect(canopyClassColors({ ramp: 'unknown' }, ramps)).toEqual(CANOPY_SHEET_COLORS)
    expect(sampleRamp(['#000000', '#ffffff'], 3)[1]).toBe('#808080')
  })

  it('shares one class list per colours and the sheet list for the sheet colours', () => {
    expect(canopyClassesWith(CANOPY_SHEET_COLORS)).toBe(CANOPY_HEIGHT_CLASSES)
    const colors = sampleRamp(['#000000', '#ffffff'], CANOPY_SHEET_COLORS.length)
    const classes = canopyClassesWith(colors)
    expect(canopyClassesWith([...colors])).toBe(classes)
    expect(classes[0].color).toBeNull()
    expect(classes[1].color).toBe('#000000')
  })

  it('carries colours in a tile URL and reads a stored choice', () => {
    const param = canopyPaletteParam(CANOPY_SHEET_COLORS)
    expect(param.startsWith('ff7f7f-4ce600')).toBe(true)
    expect(parseCanopyPalette(param)).toEqual(CANOPY_SHEET_COLORS.map((c) => c.toLowerCase()))
    expect(parseCanopyPalette('ff0000')).toBeNull()
    expect(parseCanopyColouring({ ramp: 'viridis', reverse: true })).toEqual({ ramp: 'viridis', reverse: true })
    expect(parseCanopyColouring({ ramp: 3 })).toEqual(DEFAULT_CANOPY_COLOURING)
    expect(parseCanopyColouring(null)).toEqual(DEFAULT_CANOPY_COLOURING)
  })
})
