import { describe, expect, it } from 'vitest'
import { fromArrayBuffer, writeArrayBuffer } from 'geotiff'
import { CANOPY_HEIGHT_CLASSES } from '@/lib/forestry/blockSheet/styles'
import { CATALOGUE_PROBLEMS, RASTER_SOURCES, rasterSource, sourcesByTheme } from './catalogue'
import { parseRasterSource } from './parse'
import { joinWindows, readSourceWindows, type ReadDeps, type TiffFile, type TiffImage } from './read'
import { rasterFileStem, rasterGisFiles, rasterReadme } from './save'
import { colourCells, styleColor, styleColourMap, styleLegend, styleQgis } from './style'
import { tilesFor, tileUrl } from './tileNames'
import type { RasterSource, RasterStyle } from './types'
import { clipWindow, windowCorners, type RasterWindow } from './window'

const PG: [number, number, number, number] = [-122.75, 53.88, -122.7, 53.91]

describe('the catalogue', () => {
  it('reads every source file, each id once, and resolves the canopy preset to the block sheet classes', () => {
    expect(CATALOGUE_PROBLEMS).toEqual({})
    const ids = RASTER_SOURCES.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual(expect.arrayContaining(['meta-chm-v2', 'eth-2020', 'esa-cci-biomass', 'hansen-loss']))
    const meta = rasterSource('meta-chm-v2')!
    expect(meta.style).toEqual({ kind: 'classes', classes: CANOPY_HEIGHT_CLASSES })
    for (const s of RASTER_SOURCES)
      if (s.access.kind === 'none') expect(s.unavailable).toBeTruthy()
      else expect(s.style && s.values).toBeTruthy()
  })

  it('takes a file of this site, and no other path', () => {
    const own = RASTER_SOURCES.find(({ id }) => id === 'bc-magnetic')!
    const problems = (url: string) => parseRasterSource({ ...own, access: { kind: 'cog', url } }).problems
    expect(problems('/data/geophysics/bc-magnetic.tif')).toEqual([])
    for (const url of ['/data/../secret.tif', '//elsewhere.org/a.tif', '/api/a.tif', 'http://x/a.tif'])
      expect(problems(url)).toHaveLength(1)
  })

  it('groups by theme with drawn sources first', () => {
    const [canopy] = sourcesByTheme(['canopy-height'])
    expect(canopy.sources.slice(0, 2).map((s) => s.id)).toEqual(['meta-chm-v2', 'eth-2020'])
    expect(canopy.sources.at(-1)!.access.kind).toBe('none')
  })

  it('says what is wrong with a file a person brings', () => {
    const { source, problems } = parseRasterSource({
      id: 'My Source',
      label: 'x',
      theme: 'trees',
      access: { kind: 'cog-tiles', template: 'http://x/{year}.tif', tileDeg: 0, corner: 'ne' },
    })
    expect(source).toBeNull()
    expect(problems).toEqual(
      expect.arrayContaining([
        '"id" may hold only a–z, 0–9, : and -.',
        '"access.template" must be an https link with {lat} and {lon}.',
        '"access.corner" must be "nw" or "sw".',
        '"style" must be classes, categories, a ramp or a preset.',
      ]),
    )
  })
})

describe('degree tiles', () => {
  it('names Hansen, ESA CCI and WorldCover tiles over Prince George as their files are named', () => {
    const hansen = rasterSource('hansen-loss')!.access as Extract<RasterSource['access'], { kind: 'cog-tiles' }>
    expect(tilesFor(PG, hansen).map((t) => t.url.split('/').pop())).toEqual([
      'Hansen_GFC-2025-v1.13_lossyear_60N_130W.tif',
    ])
    const cci = rasterSource('esa-cci-biomass')!.access as Extract<RasterSource['access'], { kind: 'cog-tiles' }>
    expect(tilesFor(PG, cci, 2022)[0].url).toBe(
      'https://dap.ceda.ac.uk/neodc/esacci/biomass/data/agb/maps/v7.0/geotiff/2022/N60W130_ESACCI-BIOMASS-L4-AGB-MERGED-100m-2022-fv7.0.tif',
    )
    expect(tileUrl('{NS}{lat:2}{EW}{lon:3}', 51, -123)).toBe('N51W123')
    expect(
      tilesFor([-123.5, 53.5, -122.5, 54.5], { template: '{NS}{lat:2}{EW}{lon:3}', tileDeg: 3, corner: 'sw' }).map(
        (t) => t.url,
      ),
    ).toEqual(['N51W126', 'N51W123', 'N54W126', 'N54W123'])
  })
})

describe('styles', () => {
  it('colours a loss year through its offset and leaves no loss clear', () => {
    const hansen = rasterSource('hansen-loss')!
    expect(styleColor(hansen.style!, 2004)).toBe('#ffffb2')
    const rgba = colourCells(Uint8Array.from([0, 4, 24]), hansen.style!, hansen.values)
    expect([...rgba.subarray(0, 4)]).toEqual([0, 0, 0, 0])
    expect([...rgba.subarray(4, 8)]).toEqual([255, 255, 178, 255])
    expect([...rgba.subarray(8, 12)]).toEqual([189, 0, 38, 255])
  })

  it('writes colour files in cells, a paletted QGIS style for categories', () => {
    const hansen = rasterSource('hansen-loss')!
    expect(styleColourMap(hansen.style!, hansen.values, 256).split('\r\n')[0]).toBe('1 255 255 178')
    expect(styleQgis(hansen.style!, hansen.values, 254)).toContain('value="5" label="2001–2005"')
    const cover = rasterSource('esa-worldcover')!
    expect(styleQgis(cover.style!, cover.values, 254)).toContain(
      '<paletteEntry value="10" alpha="255" color="#006400" label="Tree cover"/>',
    )
    expect(styleLegend(rasterSource('esa-cci-biomass')!.style!, 'Mg/ha')[0]).toEqual({
      label: '0 - 25 Mg/ha',
      color: '#f7fcb9',
    })
  })

  it('draws a ramp between its ends', () => {
    const ramp: RasterStyle = { kind: 'ramp', min: 0, max: 10, colors: ['#000000', '#ffffff'] }
    expect(styleColor(ramp, -1)).toBeNull()
    expect(styleColor(ramp, 5)).toBe('#808080')
    expect(styleLegend(ramp, 'm').map((r) => r.label)).toEqual(['0 m', '2.5 m', '5 m', '7.5 m', '10 m'])
  })
})

/** A stand-in GeoTIFF: a lon/lat grid of `cell` degrees from `corner`, every cell `value`, with overviews. */
function fakeTiff(corner: [number, number], cell: number, size: number, value: number, overviews = [2, 4]): TiffFile {
  const image = (factor: number): TiffImage => ({
    getWidth: () => size / factor,
    getHeight: () => size / factor,
    getOrigin: () => [...corner],
    getResolution: () => [cell, -cell],
    getGeoKeys: () => ({ GeographicTypeGeoKey: 4326, GTRasterTypeGeoKey: 1 }),
    getGDALNoData: () => null,
    getSamplesPerPixel: () => 1,
    fileDirectory: factor === 1 ? {} : { NewSubfileType: 1 },
    readRasters: async ({ window: [c0, r0, c1, r1] }) => new Uint8Array((c1 - c0) * (r1 - r0)).fill(value),
  })
  const images = [image(1), ...overviews.map(image)]
  return { getImageCount: async () => images.length, getImage: async (i) => images[i] }
}

const deps = (
  files: Record<string, TiffFile>,
  fetch: ReadDeps['fetch'] = async () => new Response('{}'),
): ReadDeps => ({
  fetch,
  openUrl: async (url) => files[url.split('?')[0]] ?? null,
  openFile: async () => {
    throw Error('no files')
  },
  decodeLerc: async () => ({ pixels: [], mask: null }),
})

describe('reading windows', () => {
  const tiles: RasterSource = {
    id: 'test',
    label: 'Test',
    theme: 'other',
    detail: 'd',
    page: 'https://x',
    credit: 'c',
    licence: 'l',
    access: { kind: 'cog-tiles', template: 'https://x/{lat}_{lon}.tif', tileDeg: 1, corner: 'nw' },
    values: { unit: 'm', type: 'uint8' },
    style: { kind: 'ramp', min: 0, max: 10, colors: ['#000000', '#ffffff'] },
  }

  it('joins the tiles of one grid into one window across a tile edge', async () => {
    const files = {
      'https://x/54_123.tif': fakeTiff([-123, 54], 0.001, 1000, 7),
      'https://x/54_122.tif': fakeTiff([-122, 54], 0.001, 1000, 9),
    }
    const [window, ...rest] = await readSourceWindows(
      tiles,
      [-122.01, 53.99, -121.99, 54],
      { maxCells: 1e6 },
      deps(files),
    )
    expect(rest).toHaveLength(0)
    expect(window.width).toBe(20)
    expect(window.data[0]).toBe(7)
    expect(window.data[19]).toBe(9)
    expect(window.corner[0]).toBeCloseTo(-122.01, 9)
    expect(windowCorners(window)[0][1]).toBeCloseTo(54, 9)
  })

  it('reads an overview when the cell asked for is coarser, or the area too large', async () => {
    const files = { 'https://x/54_123.tif': fakeTiff([-123, 54], 0.001, 1000, 7) }
    const area: [number, number, number, number] = [-123, 53.6, -122.6, 54]
    const fine = (await readSourceWindows(tiles, area, { maxCells: 1e6 }, deps(files)))[0]
    expect(fine.overview).toBe(0)
    const budget = (await readSourceWindows(tiles, area, { maxCells: 50_000 }, deps(files)))[0]
    expect(budget.overview).toBe(1)
    const target = (await readSourceWindows(tiles, area, { maxCells: 1e6, targetCellM: 300 }, deps(files)))[0]
    expect(target.overview).toBe(2)
    await expect(readSourceWindows(tiles, area, { maxCells: 1000 }, deps(files))).rejects.toThrow(/too large/)
  })

  it('searches STAC and signs Planetary Computer assets with a token', async () => {
    const calls: string[] = []
    const stac: RasterSource = {
      ...tiles,
      access: { kind: 'stac', api: 'https://stac/api', collection: 'c', asset: 'map', sign: 'planetary-computer' },
    }
    const fetch = (async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}${init?.body ? ` ${init.body}` : ''}`)
      if (url.endsWith('/search'))
        return new Response(
          JSON.stringify({ features: [{ id: 'one', assets: { map: { href: 'https://blob/one.tif' } } }] }),
        )
      return new Response(
        JSON.stringify({ token: 'sig=1', 'msft:expiry': new Date(Date.now() + 3_600_000).toISOString() }),
      )
    }) as typeof globalThis.fetch
    const opened: string[] = []
    const d = deps({ 'https://blob/one.tif': fakeTiff([-123, 54], 0.001, 1000, 3) }, fetch)
    const open = d.openUrl
    d.openUrl = (url, s) => (opened.push(url), open(url, s))
    const [window] = await readSourceWindows(stac, PG, { maxCells: 1e6, year: 2021 }, d)
    expect(window.data[0]).toBe(3)
    expect(calls[0]).toContain('"datetime":"2021-01-01T00:00:00Z/2021-12-31T23:59:59Z"')
    expect(calls[1]).toBe('GET https://planetarycomputer.microsoft.com/api/sas/v1/token/c')
    expect(opened).toEqual(['https://blob/one.tif?sig=1'])
  })

  it('keeps windows on different grids apart', () => {
    const a: RasterWindow = {
      epsg: 4326,
      corner: [0, 1],
      cell: [0.1, -0.1],
      width: 1,
      height: 1,
      data: new Uint8Array(1),
      nodata: null,
      overview: 0,
      sources: ['a'],
    }
    expect(joinWindows([a, { ...a, epsg: 32610, sources: ['b'] }])).toHaveLength(2)
  })
})

describe('saving', () => {
  it('writes a uint16 window as a GeoTIFF GDAL reads back, clipped, with its colour files and README', async () => {
    const cci = rasterSource('esa-cci-biomass')!
    const data = new Uint16Array(100).fill(120)
    const window: RasterWindow = {
      epsg: 4326,
      corner: [-122.75, 53.91],
      cell: [0.001, -0.001],
      width: 10,
      height: 10,
      data,
      nodata: null,
      overview: 0,
      sources: ['t'],
    }
    const ring = [
      [-122.75, 53.91],
      [-122.745, 53.91],
      [-122.745, 53.905],
      [-122.75, 53.905],
      [-122.75, 53.91],
    ]
    const { files, notes } = await rasterGisFiles({
      source: cci,
      style: cci.style!,
      windows: [window],
      area: { name: 'Block 1', shape: { type: 'Polygon', coordinates: [ring] } },
      year: 2022,
      write: writeArrayBuffer as never,
      read: fromArrayBuffer as never,
    })
    expect(Object.keys(files)).toEqual([
      'esa-cci-biomass_Block-1-2022.tif',
      'esa-cci-biomass_Block-1-2022.clr',
      'esa-cci-biomass_Block-1-2022.qml',
    ])
    expect(notes[0].cells).toBe(25)
    const tif = files['esa-cci-biomass_Block-1-2022.tif'] as Uint8Array
    const image = await (
      await fromArrayBuffer(tif.buffer.slice(tif.byteOffset, tif.byteOffset + tif.byteLength) as ArrayBuffer)
    ).getImage()
    const [values] = (await image.readRasters()) as unknown as Uint16Array[]
    expect(values[0]).toBe(120)
    expect(values[99]).toBe(65_535)
    expect(image.getGDALNoData()).toBe(65_535)
    expect(image.getGeoKeys().GeographicTypeGeoKey).toBe(4326)
    const readme = rasterReadme(cci, notes, { classesNote: 'Plan colours.' })
    expect(readme).toContain('Licence: ESA CCI Biomass terms')
    expect(readme).toContain('65535 is no data')
  })

  it('names files by the source id, or a source of the person’s by its name', () => {
    expect(rasterFileStem({ id: 'hansen-loss', label: 'x' }, 'Block 1 · east')).toBe('hansen-loss_Block-1-east')
    expect(rasterFileStem({ id: 'my:chm-mx5gaj4d1', label: 'Block 7 CHM.tif' }, 'Plan view')).toBe(
      'Block-7-CHM_Plan-view',
    )
  })

  it('clips a window in place', () => {
    const window: RasterWindow = {
      epsg: 4326,
      corner: [0, 1],
      cell: [0.1, -0.1],
      width: 10,
      height: 10,
      data: new Uint8Array(100).fill(1),
      nodata: null,
      overview: 0,
      sources: [],
    }
    const { cells } = clipWindow(
      window,
      {
        type: 'Polygon',
        coordinates: [
          [
            [0, 1],
            [0.5, 1],
            [0.5, 0.5],
            [0, 0.5],
            [0, 1],
          ],
        ],
      },
      255,
    )
    expect(cells).toBe(25)
    expect(window.data[99]).toBe(255)
  })
})
