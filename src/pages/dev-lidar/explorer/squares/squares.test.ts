import { createLazPerf } from 'laz-perf'
import { expect, it, vi } from 'vitest'
import { availableAttributes } from '../attributes'
import { hasTrees } from '../cloud'
import { geographicSite, publicPlot, siteOf } from '../overview/location/site'
import { surveyDetails } from '../overview/surveyDetails'
import { isSquare } from '../usePlot'
import { nodesAt, numberNodes, readSquare } from './ept'
import { COLUMNS, inGrid, ROWS, squareAt, squareOrigin, tileEdge, TILE_RETURNS } from './squares'
import { geographic } from '../../imports/coordinates'

const bounds = [-13672825, 7148662, -672, -13670027, 7151460, 2126]
const at = (x: number, y: number) => geographic([x, y], 'EPSG:3157') as [number, number]

it('continues the grid of the inventory cores', () => {
  // The corner that the inventory records for core 13-21.
  expect(squareAt(-122.8158788493608 + 1e-6, 53.89675745534002 + 1e-6)).toBe('13-21')
  expect(squareOrigin('13-21')).toEqual([512100, 5972050])
  expect(squareAt(...at(512499.9, 5971500.1))).toBe('20-10')
  expect(squareAt(...at(512500.1, 5971500.1))).toBe('21-10')
  expect(squareAt(-122.9, 53.89)).toBeNull()
  expect(tileEdge()).toHaveLength(5)
  expect(inGrid('13-21') && !isSquare('13-21')).toBe(true)
  expect(isSquare('20-10')).toBe(true)
  for (const id of ['020-10', COLUMNS + '-1', '1-' + ROWS, '20', '20-10-1', 'nazko', '3792', '-1-5'])
    expect(isSquare(id)).toBe(false)
})

/** A file of the published cloud, without its compression. */
function las(points: [lon: number, lat: number, z: number, cls: number, withheld?: boolean][]) {
  const view = new DataView(new ArrayBuffer(227 + 29 * points.length))
  const offset = [-13671426, 7150061, 727]
  'LASF'.split('').forEach((c, i) => view.setUint8(i, c.charCodeAt(0)))
  view.setUint8(24, 1)
  view.setUint8(25, 2)
  view.setUint16(94, 227, true)
  view.setUint32(96, 227, true)
  view.setUint8(104, 1)
  view.setUint16(105, 29, true)
  view.setUint32(107, points.length, true)
  for (let k = 0; k < 3; k++) {
    view.setFloat64(131 + 8 * k, 0.01, true)
    view.setFloat64(155 + 8 * k, offset[k], true)
  }
  points.forEach(([lon, lat, z, cls, withheld], i) => {
    const to = 227 + 29 * i
    const x = (6378137 * lon * Math.PI) / 180,
      y = 6378137 * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
    ;[x, y, z].forEach((v, k) => view.setInt32(to + 4 * k, Math.round((v - offset[k]) / 0.01), true))
    view.setUint16(to + 12, 100 + i, true)
    view.setUint8(to + 14, 2 | (3 << 3))
    view.setUint8(to + 15, cls | (withheld ? 128 : 0))
    view.setInt8(to + 16, -12)
    view.setUint16(to + 18, 10005, true)
    view.setFloat64(to + 20, 404928281.5 + i, true)
  })
  return view.buffer
}

const [west, south] = squareOrigin('20-10')
const ground = Array.from({ length: 2500 }, (_, i): Parameters<typeof las>[0][number] => {
  const [dx, dy] = [(i % 50) + 0.5, Math.floor(i / 50) + 0.5]
  return [...at(west + dx, south + dy), 700 + dx / 10, 2]
})
const root = las([
  ...ground,
  [...at(west + 20, south + 30), 712, 1],
  [...at(west + 20, south + 30), 713, 1, true],
  [...at(west - 1, south + 30), 720, 1],
])
const counts = { '0-0-0-0': 2503, '1-0-0-0': TILE_RETURNS - 2503 - 7, '5-31-31-9': 7 }
const published = (hierarchy: object = counts, points = TILE_RETURNS) =>
  vi.fn(async (path: string) => {
    const json = { 'ept.json': { bounds, points, dataType: 'laszip' }, 'ept-hierarchy/0-0-0-0.json': hierarchy }[path]
    if (json) return new TextEncoder().encode(JSON.stringify(json)).buffer
    if (path === 'ept-data/0-0-0-0.laz') return root
    throw Error('Not needed: ' + path)
  })

it('reads only the files that reach the square, and takes the slope out', async () => {
  // The second node covers the southwest of the tile, so move it away.
  const read = published({ ...counts, '1-0-0-0': 0, '5-31-31-9': TILE_RETURNS - 2503 })
  const steps = vi.fn()
  const cloud = await readSquare('20-10', read, () => createLazPerf(), steps)
  expect(read.mock.calls.map(([path]) => path)).toEqual([
    'ept.json',
    'ept-hierarchy/0-0-0-0.json',
    'ept-data/0-0-0-0.laz',
  ])
  expect(steps).toHaveBeenLastCalledWith(1, 1)
  // Neither the withheld return nor the one outside.
  expect(cloud.ids).toHaveLength(2501)
  expect(cloud.ids[2500]).toBe(2500)
  const k = 3 * 2500
  expect(cloud.positions[k]).toBeCloseTo(20, 1)
  expect(cloud.positions[k + 1]).toBeCloseTo(30, 1)
  expect(cloud.positions[k + 2]).toBeCloseTo(10, 1)
  expect(cloud.elevation![2500]).toBeCloseTo(712, 2)
  expect(Math.max(...cloud.positions.filter((_, i) => i % 3 === 2 && i < k))).toBeLessThan(0.2)
  expect(cloud).toMatchObject({ id: '20-10', crs: 3157, size: 50, sourceCount: 2501, scanDegrees: true })
  expect([cloud.returnNumber![0], cloud.numberOfReturns![0], cloud.scanAngle![0], cloud.pointSource![0]]).toEqual([
    2, 3, -12, 10005,
  ])
  expect(cloud.gpsTime![1]).toBe(404928282.5)

  // It has no trees, and its position is public.
  expect(hasTrees(cloud)).toBe(false)
  expect(availableAttributes(cloud, cloud.models[0])).not.toContain('instance')
  expect(publicPlot(cloud)).toBe(true)
  expect(publicPlot({ ...cloud, local: { segments: false } as typeof cloud.local })).toBe(false)
  expect(geographicSite(siteOf(cloud))).not.toBeNull()
  expect(surveyDetails(cloud)).toMatchObject({ identifier: 'BC square 20-10', sourceCount: 2501 })
})

it('stops at a cloud that is not the one it knows, and at a square without returns', async () => {
  const laz = () => createLazPerf()
  await expect(readSquare('20-10', published(counts, 5), laz)).rejects.toThrow(/has changed/)
  await expect(readSquare('20-10', published({ ...counts, '0-0-0-0': 9 }), laz)).rejects.toThrow(/has changed/)
  await expect(readSquare('20-10', published({ ...counts, 'x-1': 9 }), laz)).rejects.toThrow(/has changed/)
  const away = { ...counts, '1-0-0-0': 0, '5-31-31-9': TILE_RETURNS - 2503 }
  await expect(readSquare('5-5', published(away), laz)).rejects.toThrow(/no returns in this square/)
})

it('numbers returns by node, however the index is ordered', () => {
  const nodes = numberNodes({ '2-10-0-0': 5, '0-0-0-0': 3, '2-9-0-0': 4, '1-0-1-0': 0 })
  expect(nodes.map(({ key, first }) => [key, first])).toEqual([
    ['0-0-0-0', 0],
    ['1-0-1-0', 3],
    ['2-9-0-0', 3],
    ['2-10-0-0', 7],
  ])
  expect(nodesAt(nodes, bounds, squareOrigin('20-10')).map(({ key }) => key)).toEqual(['0-0-0-0'])
})
