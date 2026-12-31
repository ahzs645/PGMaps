import { describe, expect, it } from 'vitest'
import { tilePointLonLat, tileReadWindow } from '@/lib/sentinel2/tiles'
import { utm, type RasterReader, type RasterRequest } from '@/lib/sentinel2/window'
import {
  imagesForTile,
  parseUavTileUrl,
  readUavTile,
  tileBounds,
  UAV_TILE_MAX_IMAGES,
  UAV_TILE_MIN_ZOOM,
  UAV_TILE_SIZE,
  uavTileUrl,
  type UavTileImage,
} from './uavTiles'

// The Chilako River flight (2024-10-05), 5 cm orthophoto in UTM zone 10, and a zoom-18 tile on it.
const CHILAKO: UavTileImage = {
  href: 'https://imagery-uav-bc.s3.amazonaws.com/fraser/nechacko/2024/chilako_mud1/odm_orthophoto/odm_orthophoto.tif',
  epsg: 32610,
  pixelM: 0.05,
  bbox: [-122.9727, 53.8303, -122.9667, 53.8342],
  date: '2024-10-05',
}
const Z = 18
const lonLatTile = (lon: number, lat: number, z: number) => {
  const n = 2 ** z
  const x = Math.floor(((lon + 180) / 360) * n)
  const rad = (lat * Math.PI) / 180
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n)
  return { x, y }
}
const { x: X, y: Y } = lonLatTile(-122.9697, 53.8322, Z)

/** A reader whose image covers the west half of each read in one colour; the east half is clear by alpha (or black). */
function halfReader(bandsCount: 3 | 4): RasterReader & { requests: RasterRequest[] } {
  const requests: RasterRequest[] = []
  return {
    requests,
    async read(_href, request) {
      requests.push(request)
      const size = request.width * request.height
      const bands = Array.from({ length: bandsCount }, () => new Uint8Array(size))
      for (let row = 0; row < request.height; row++)
        for (let column = 0; column < request.width / 2; column++) {
          const i = row * request.width + column
          bands[0][i] = 200
          bands[1][i] = 120
          bands[2][i] = 40
          if (bandsCount === 4) bands[3][i] = 255
        }
      return { width: request.width, height: request.height, bands }
    },
  }
}

describe('UAV orthophoto tiles', () => {
  it('reads a deep tile at the image’s own 5 cm and a shallow one from a coarser overview', () => {
    expect(tileReadWindow(21, X << 3, Y << 3, 32610, 0.05).pixelM).toBe(0.05)
    const shallow = tileReadWindow(14, X >> 4, Y >> 4, 32610, 0.05)
    // A zoom-14 pixel here is 5.6 m on the ground: the coarsest power of two of 5 cm under it is 3.2 m.
    expect(shallow.pixelM).toBeCloseTo(0.05 * 2 ** 6, 6)
    expect(shallow.width).toBeLessThan(600)
  })

  it('round-trips its URL and finds the images under a tile, oldest first', () => {
    expect(parseUavTileUrl(uavTileUrl('ortho near PG').replace('{z}/{x}/{y}', `${Z}/${X}/${Y}`))).toEqual({
      set: 'ortho near PG',
      z: Z,
      x: X,
      y: Y,
    })
    expect(parseUavTileUrl('pgmaps-s2://32610/1/2/3?cog=x')).toBeNull()
    const newer = { ...CHILAKO, href: CHILAKO.href.replace('2024', '2026'), date: '2026-05-01' }
    expect(imagesForTile([newer, CHILAKO], Z, X, Y).map((i) => i.date)).toEqual(['2024-10-05', '2026-05-01'])
    const far = lonLatTile(-122.75, 53.92, Z)
    expect(imagesForTile([CHILAKO], Z, far.x, far.y)).toEqual([])
    const many = Array.from({ length: 10 }, (_, i) => ({ ...CHILAKO, href: `${CHILAKO.href}?${i}` }))
    expect(imagesForTile(many, Z, X, Y)).toHaveLength(UAV_TILE_MAX_IMAGES)
    const [west, south, east, north] = tileBounds(Z, X, Y)
    expect(west).toBeLessThan(-122.9697)
    expect(east).toBeGreaterThan(-122.9697)
    expect(south).toBeLessThan(53.8322)
    expect(north).toBeGreaterThan(53.8322)
  })

  it('draws the image where its alpha is set and leaves the rest clear', async () => {
    const reader = halfReader(4)
    const rgba = (await readUavTile([CHILAKO], Z, X, Y, reader))!
    expect(reader.requests).toHaveLength(1)
    const at = (px: number, py: number) =>
      Array.from(rgba.slice((py * UAV_TILE_SIZE + px) * 4, (py * UAV_TILE_SIZE + px) * 4 + 4))
    expect(at(2, 128)).toEqual([200, 120, 40, 255])
    expect(at(253, 128)).toEqual([0, 0, 0, 0])
    // The boundary runs north–south in UTM, so it is near the middle of the tile, a little skewed.
    const projection = utm(32610)
    const [ux] = projection.forward(tilePointLonLat(Z, X, Y, 128, 128))
    expect(Number.isFinite(ux)).toBe(true)
  })

  it('treats black as clear for a three-band image, and returns null for a tile with nothing drawn', async () => {
    expect(await readUavTile([CHILAKO], Z, X, Y, halfReader(3))).not.toBeNull()
    const clear: RasterReader = {
      read: async (_href, request) => ({
        width: request.width,
        height: request.height,
        bands: Array.from({ length: 4 }, () => new Uint8Array(request.width * request.height)),
      }),
    }
    expect(await readUavTile([CHILAKO], Z, X, Y, clear)).toBeNull()
    expect(await readUavTile([CHILAKO], UAV_TILE_MIN_ZOOM - 1, X >> 7, Y >> 7, halfReader(4))).toBeNull()
    expect(await readUavTile([], Z, X, Y, halfReader(4))).toBeNull()
  })
})
