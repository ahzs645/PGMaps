import { describe, expect, it } from 'vitest'
import {
  isLidarBcCacheUrl,
  LIDAR_BC_FETCH_MAX_TILES,
  lidarBcTileUrl,
  parseLidarBcFetchRequest,
  parseWholeCatchmentsRequest,
} from './contract'

const TILE = 'https://nrs.objectstore.gov.bc.ca/gdwuts/093/093i/2019/dem/bc_093i003_xli1m_utm10_2019.tif'

describe('lidarBcTileUrl', () => {
  it('accepts a DEM tile in the LidarBC object store', () => {
    expect(lidarBcTileUrl(TILE)).toBe(TILE)
    expect(lidarBcTileUrl(TILE.replace('.tif', '.TIFF'))).toBeTruthy()
  })
  it.each([
    ['http', TILE.replace('https:', 'http:')],
    ['another host', TILE.replace('nrs.objectstore', 'evil.objectstore')],
    ['a port', TILE.replace('.ca/', '.ca:8443/')],
    ['credentials', TILE.replace('https://', 'https://a:b@')],
    ['a query', `${TILE}?x=1`],
    ['a fragment', `${TILE}#x`],
    ['another bucket', TILE.replace('/gdwuts/', '/other/')],
    ['a point cloud', TILE.replace('.tif', '.laz')],
    ['a percent-encoded name', TILE.replace('/dem/', '/d%20m/')],
    ['an empty segment', TILE.replace('/dem/', '/dem//')],
    ['not a string', 42],
  ])('refuses %s', (_, url) => expect(lidarBcTileUrl(url)).toBeNull())
})

describe('parseLidarBcFetchRequest', () => {
  it('keeps a valid request', () => {
    expect(parseLidarBcFetchRequest({ requestId: 'abc_1', urls: [TILE] })).toEqual({ requestId: 'abc_1', urls: [TILE] })
  })
  it('refuses bad ids, empty, oversized, duplicated or foreign lists', () => {
    expect(() => parseLidarBcFetchRequest({ requestId: 'a b', urls: [TILE] })).toThrow(/request id/)
    expect(() => parseLidarBcFetchRequest({ requestId: 'a', urls: [] })).toThrow(/1 to/)
    expect(() =>
      parseLidarBcFetchRequest({
        requestId: 'a',
        urls: Array.from({ length: LIDAR_BC_FETCH_MAX_TILES + 1 }, (_, i) => TILE.replace('.tif', `${i}.tif`)),
      }),
    ).toThrow(/1 to/)
    expect(() => parseLidarBcFetchRequest({ requestId: 'a', urls: [TILE, TILE] })).toThrow(/twice/)
    expect(() => parseLidarBcFetchRequest({ requestId: 'a', urls: ['https://example.com/a.tif'] })).toThrow(/Only/)
  })
})

describe('parseWholeCatchmentsRequest', () => {
  it('keeps finite points and refuses the rest', () => {
    const ok = { requestId: 'r', anchor: [-122.7, 53.9], points: [{ id: 'mapped:1', coordinate: [-122.7, 53.9] }] }
    expect(parseWholeCatchmentsRequest(ok)).toEqual(ok)
    expect(() => parseWholeCatchmentsRequest({ ...ok, anchor: [NaN, 0] })).toThrow(/anchor/)
    expect(() => parseWholeCatchmentsRequest({ ...ok, points: [{ id: 1, coordinate: [0, 0] }] })).toThrow(/crossing/)
    expect(() => parseWholeCatchmentsRequest({ ...ok, points: [{ id: 'a', coordinate: [0, 91] }] })).toThrow(/crossing/)
  })
})

it('recognizes only cache URLs', () => {
  expect(isLidarBcCacheUrl(`pgmaps://lidarbc-cache/${'a'.repeat(64)}.tif`)).toBe(true)
  expect(isLidarBcCacheUrl(`pgmaps://app/${'a'.repeat(64)}.tif`)).toBe(false)
  expect(isLidarBcCacheUrl(`pgmaps://lidarbc-cache/../${'a'.repeat(64)}.tif`)).toBe(false)
})
