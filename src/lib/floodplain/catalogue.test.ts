import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import proj4 from 'proj4'
import { tallyCodeImage, type CodeImage } from './cogSummary'
import { floodplainSearchUrl, parseFloodplainItem, parseFloodplainSearch } from './stac'
import {
  CHANGE_COLOURS,
  changeKind,
  floodplainTileUrl,
  lookColour,
  parseFloodplainTileUrl,
  tileReadWindow,
  warpCodes,
} from './tiles'
import { treeChange } from './transition'
import { demWindowFor, EPSG_3979, fwaStreamsUrl, streamsOnWindow, valleyHaInside, VCA_MAX_CELLS_A_SIDE } from './vcaRun'

/** necr_all_ff04 as the catalogue served it on 20 December 2026, its footprint geometry and class lists cut. */
const necr = JSON.parse(readFileSync(new URL('./fixtures/necr_item.json', import.meta.url), 'utf8'))

describe('stac-floodplains-bc items', () => {
  it("reads the Nechako River item's COGs and published figures", () => {
    const item = parseFloodplainItem(necr)!
    expect(item.wsg).toBe('NECR')
    expect(item.epsg).toBe(32610)
    expect(item.transitionHref).toBe(
      'https://stac-floodplains-bc.s3.us-west-2.amazonaws.com/necr_all_ff04/transition_2017_2023.tif',
    )
    expect(item.classifiedHrefs[2017]).toMatch(/classified_2017\.tif$/)
    expect(item.published).toMatchObject({ grossLossHa: 4463.8, grossGainHa: 2199.3, netHa: -2264.5 })
    expect(item.published.floodplainKm2.ff04).toBe(749.44)
  })

  it('refuses an asset off the catalogue bucket and sorts the search by group', () => {
    const elsewhere = structuredClone(necr)
    elsewhere.assets.transition_2017_2023.href = 'https://example.com/x.tif'
    expect(parseFloodplainItem(elsewhere)).toBeNull()
    const other = { ...structuredClone(necr), id: 'bulk_all_ff04' }
    other.properties.wsg = 'BULK'
    expect(parseFloodplainSearch({ features: [necr, other, elsewhere] }).map((i) => i.wsg)).toEqual(['BULK', 'NECR'])
    expect(floodplainSearchUrl()).toContain('fields=id%2Cbbox%2Cproperties')
  })
})

describe('floodplain tiles', () => {
  it('colours tree loss, gain, other change and the stable floodplain', () => {
    expect(changeKind(2011)).toBe('loss')
    expect(changeKind(11002)).toBe('gain')
    expect(changeKind(5011)).toBe('other')
    expect(changeKind(1001)).toBe('stable')
    expect(lookColour('change', -2147483648, -2147483648)).toBeNull()
    expect(lookColour('change', 2011, null)?.slice(0, 3)).toEqual([0xd7, 0x30, 0x1f])
    expect(CHANGE_COLOURS.loss).toBe('#d7301f')
    expect(lookColour('landcover', 255, 255)).toBeNull()
    expect(lookColour('landcover', 2, 255)).toEqual([0x39, 0x7d, 0x49, 255])
  })

  it('round-trips its tile URL and only for the catalogue bucket', () => {
    const href = 'https://stac-floodplains-bc.s3.us-west-2.amazonaws.com/necr_all_ff04/transition_2017_2023.tif'
    const url = floodplainTileUrl(32610, href, 'change').replace('{z}/{x}/{y}', '12/655/1307')
    expect(parseFloodplainTileUrl(url, 'https://stac-floodplains-bc.s3.us-west-2.amazonaws.com/')).toEqual({
      epsg: 32610,
      z: 12,
      x: 655,
      y: 1307,
      look: 'change',
      cogHref: href,
    })
    expect(parseFloodplainTileUrl(url, 'https://elsewhere/')).toBeNull()
  })

  it('warps a uniform read onto the whole tile', () => {
    const read = tileReadWindow(12, 655, 1307, 32610)
    const rgba = warpCodes(read, new Float64Array(read.width * read.height).fill(2011), null, 'change', 12, 655, 1307)
    expect(rgba[3]).toBe(255)
    expect(rgba[rgba.length - 1]).toBe(255)
  })
})

describe('transition counts from a COG', () => {
  // A 4 × 4 image of 2 × 2 tiles at 10 m: the left half trees lost, the right half stable trees.
  const cells = Float64Array.from({ length: 16 }, (_, i) => (i % 4 < 2 ? 2011 : 2002))
  const image: CodeImage = {
    width: 4,
    height: 4,
    tileWidth: 2,
    tileHeight: 2,
    origin: [0, 40],
    pixel: 10,
    nodata: null,
    readWindow: async ([l, t, r, b]) => {
      const out: number[] = []
      for (let y = t; y < b; y++) for (let x = l; x < r; x++) out.push(cells[y * 4 + x])
      return out
    },
  }

  it('counts every cell, or only those inside a polygon', async () => {
    expect(treeChange(await tallyCodeImage(image), 100).lossHa).toBeCloseTo(0.08)
    const westHalf: [number, number][][][] = [
      [
        [
          [0, 0],
          [20, 0],
          [20, 40],
          [0, 40],
        ],
      ],
    ]
    const counts = await tallyCodeImage(image, { mask: westHalf })
    expect([...counts]).toEqual([[2011, 8]])
  })
})

describe('valley confinement on MRDEM-30', () => {
  it('snaps the window to the 30 m grid and refuses one too big', () => {
    const dem = demWindowFor([-124.1, 53.95, -123.9, 54.05])
    expect(dem.width).toBeLessThanOrEqual(VCA_MAX_CELLS_A_SIDE)
    expect((dem.origin[0] + 2500020) % 30).toBeCloseTo(0)
    expect(() => demWindowFor([-126, 53, -122, 56])).toThrow(/zoom in/)
  })

  it('puts FWA streams on the grid and counts the valley inside the area only', () => {
    const bounds: [number, number, number, number] = [-124.1, 53.95, -123.9, 54.05]
    const dem = demWindowFor(bounds)
    const streams = streamsOnWindow(
      [
        {
          geometry: {
            type: 'LineString',
            coordinates: [
              [-124.0, 54.0, 640],
              [-123.95, 54.0, 630],
            ],
          },
          properties: { upstream_area_ha: 2_451_577, map_upstream: 634, channel_width: 134 },
        },
        { geometry: { type: 'LineString', coordinates: [[-124.0, 54.0]] }, properties: { upstream_area_ha: null } },
      ],
      dem,
    )
    expect(streams).toHaveLength(1)
    const [x, y] = streams[0].line[0]
    expect(x).toBeGreaterThan(0)
    expect(y).toBeGreaterThan(0)
    const all = new Uint8Array(dem.width * dem.height).fill(1)
    const inside = valleyHaInside(all, dem, bounds)
    // The area in EPSG:3979 metres (the grid's own), by the shoelace over the densified outline:
    // the Lambert conic's scale at 54° N is ~0.984, so ~3% under the ground's 14,536 ha.
    const [w, s, e, n] = bounds
    const ring: [number, number][] = []
    for (let i = 0; i < 64; i++) ring.push([w + ((e - w) * i) / 64, s])
    for (let i = 0; i < 64; i++) ring.push([e, s + ((n - s) * i) / 64])
    for (let i = 0; i < 64; i++) ring.push([e - ((e - w) * i) / 64, n])
    for (let i = 0; i < 64; i++) ring.push([w, n - ((n - s) * i) / 64])
    const xy = ring.map((p) => proj4(EPSG_3979, p))
    let twice = 0
    for (let i = 0; i < xy.length; i++) {
      const [x0, y0] = xy[i]
      const [x1, y1] = xy[(i + 1) % xy.length]
      twice += x0 * y1 - x1 * y0
    }
    const boundsHa = Math.abs(twice) / 2 / 1e4
    expect(boundsHa).toBeGreaterThan(14_000)
    expect(boundsHa).toBeLessThan(14_300)
    expect(Math.abs(inside / boundsHa - 1)).toBeLessThan(0.01)
    expect(fwaStreamsUrl(bounds, 3)).toContain('filter=stream_order%3E%3D3')
  })
})
