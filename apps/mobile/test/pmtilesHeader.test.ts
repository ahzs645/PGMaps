import { describe, expect, it } from 'vitest'
import { PMTILES_HEADER_BYTES, readPmtilesHeader } from '../src/basemap/pmtilesHeader'
import { pmtilesStyle } from '../src/basemap/styles'

/** A v3 header as the spec lays it out. */
function header(tileType: number) {
  const bytes = new Uint8Array(PMTILES_HEADER_BYTES)
  bytes.set([...'PMTiles'].map((c) => c.charCodeAt(0)), 0)
  bytes[7] = 3
  bytes[99] = tileType
  bytes[100] = 4
  bytes[101] = 15
  const view = new DataView(bytes.buffer)
  ;[-123.5, 53.5, -122.0, 54.5].forEach((v, i) => view.setInt32(102 + i * 4, Math.round(v * 1e7), true))
  bytes[118] = 10
  view.setInt32(119, -122.75e7, true)
  view.setInt32(123, 53.9e7, true)
  return bytes
}

describe('PMTiles header', () => {
  it('reads tile type, zooms, bounds and centre', () => {
    const h = readPmtilesHeader(header(1))
    expect(h).toEqual({
      tileType: 'mvt',
      minZoom: 4,
      maxZoom: 15,
      bounds: [-123.5, 53.5, -122, 54.5],
      center: { zoom: 10, lon: -122.75, lat: 53.9 },
    })
    expect(readPmtilesHeader(header(3)).tileType).toBe('jpeg')
  })

  it('refuses what is not a v3 archive', () => {
    expect(() => readPmtilesHeader(new Uint8Array(10))).toThrow(/too short/)
    const v2 = header(1)
    v2[7] = 2
    expect(() => readPmtilesHeader(v2)).toThrow(/version 2/)
    const zip = header(1)
    zip[0] = 0x50 + 1
    expect(() => readPmtilesHeader(zip)).toThrow(/not a PMTiles/)
  })

  it('points the style at the file through pmtiles://', () => {
    const style = pmtilesStyle('file:///data/basemaps/pg.pmtiles', 'jpeg') as { sources: { local: { url: string } } }
    expect(style.sources.local.url).toBe('pmtiles://file:///data/basemaps/pg.pmtiles')
    expect(() => pmtilesStyle('file:///x', 'avif')).toThrow(/cannot draw avif/)
  })
})
