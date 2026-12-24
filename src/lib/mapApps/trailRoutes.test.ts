import { open } from 'node:fs/promises'
import { Compression } from 'pmtiles'
import { expect, it, vi } from 'vitest'
import { localFrame } from '../routeTools/geometry'
import { buildSnapNetwork } from '../routeTools/snapping'
import { boundedGunzip, miniMapDirectory } from './miniApp'
import { edgeClimb, readTrailHeights } from './trailHeights'
import { isLoopLayer, type TaggedTrail } from './trailLoop'
import type { LoopLine, Point } from './trailLoopGraph'
import { findTrailRoutes, sortRoutes, type TrailRoute } from './trailRoutes'
import { openTrailTiles, type TrailTiles } from './trailTiles'

const frame = localFrame([-122.8, 53.9])
const at = (x: number, y: number) => frame.toLngLat(x, y) as Point
const signal = new AbortController().signal

it('reads heights in the direction walked, through a junction, and leaves relative profiles out', async () => {
  // Up 100 m and down 40 m over 1 km, split by a side trail at 500 m.
  const profile = Array.from({ length: 21 }, (_, i) => (i <= 10 ? 700 + i * 10 : 800 - (i - 10) * 4))
  const main: Point[] = [at(0, 0), at(250, 0), at(500, 0), at(1000, 0)]
  const lines: LoopLine[] = [
    { name: 'Main', direction: 0, path: main, tag: 'trails:1' },
    { name: 'Side', direction: 0, path: [at(500, 0), at(500, 300)], tag: 'trails:2' },
  ]
  const trail = (id: number, length: number, more: object): [string, TaggedTrail] => [
    'trails:' + id,
    { layer: 'trails', id, length, details: JSON.stringify({ at: [-122.8, 53.9], ...more }) },
  ]
  const trails = new Map([trail(1, 1000, { profile }), trail(2, 300, { profile: [0, 50], relative: true })])
  const getZxy = vi.fn(async () => undefined)
  const tiles = { minZoom: 0, maxZoom: 12, archive: { getZxy } } as unknown as TrailTiles
  const heights = await readTrailHeights(tiles, 12, [[0, 0]], lines, trails, signal)
  // The whole line is in hand, so no parent tile is read for it.
  expect(getZxy).not.toHaveBeenCalled()
  const { directed, network } = buildSnapNetwork(lines)
  const climbs = [...directed.values()].flat().map((edge) => {
    const east = edge.path.at(-1)!.x > edge.path[0].x
    return [edge.name, Math.round(edge.path[0].x) + (east ? '→' : '←'), Math.round(edgeClimb(heights(edge)))]
  })
  const [west] = [...network.geometry.values()].map((edge) => Math.round(edge.path[0].x))
  expect(
    climbs
      .filter(([name]) => name === 'Main')
      .map((row) => row[2])
      .sort(),
  ).toEqual([0, 0, 100, 40].sort())
  expect(climbs).toContainEqual(['Main', west + '→', 100])
  expect(climbs.filter(([name]) => name === 'Side').every((row) => row[2] === 0)).toBe(true)
})

it('sorts options by distance, climb or time, with an unknown climb last', () => {
  const route = (metres: number, minutes: number, climb?: number) => ({ metres, minutes, climb }) as TrailRoute
  const [short, flat, unknown] = [route(1000, 40, 200), route(2000, 30, 10), route(1500, 50)]
  const all = [unknown, flat, short]
  expect(sortRoutes(all, 'distance')).toEqual([short, unknown, flat])
  expect(sortRoutes(all, 'climb')).toEqual([flat, short, unknown])
  expect(sortRoutes(all, 'time')).toEqual([flat, short, unknown])
})

it('refuses places too far apart or off the globe before reading the package', async () => {
  const getZxy = vi.fn()
  const tiles = { minZoom: 0, maxZoom: 12, archive: { getZxy } } as unknown as TrailTiles
  const far = findTrailRoutes(tiles, ['trails'], at(0, 0), at(30000, 0), signal)
  await expect(far).rejects.toThrow(/within 25 km/)
  await expect(findTrailRoutes(tiles, ['trails'], at(0, 0), [NaN, 0], signal)).rejects.toThrow(/Choose a start/)
  await expect(findTrailRoutes(tiles, ['archive'], at(0, 0), at(9, 0), signal)).rejects.toThrow(/hiking trail layer/)
  expect(getZxy).not.toHaveBeenCalled()
})

// Optional, as in trailLoop.test.ts: the private package stays out of git.
const zip = process.env.PGMAPS_TRAIL_ZIP
it.skipIf(!zip)('offers several ways between two parking lots in the BC trail package', async () => {
  const file = await open(zip!, 'r')
  try {
    const { map, manifest, read } = await miniMapDirectory({
      size: (await file.stat()).size,
      async read(start, length) {
        const data = new Uint8Array(length)
        const { bytesRead } = await file.read(data, 0, length, start)
        return data.subarray(0, bytesRead)
      },
    })
    const tiles = await openTrailTiles(
      async (offset, length) =>
        (await read(map.start + offset, Math.min(length, map.end - map.start - offset))).slice().buffer,
      async (data, compression) =>
        compression === Compression.None
          ? data
          : boundedGunzip(new Uint8Array(data), 16 * 1024 * 1024, 'Too large').buffer,
    )
    const layers = manifest.layers.filter((layer) => layer.visible && isLoopLayer(layer)).map((layer) => layer.id)
    const unbc: Point = [-122.82108, 53.88722]
    const lake: Point = [-122.83222, 53.89528]
    const { routes, forks } = await findTrailRoutes(tiles, layers, unbc, lake, signal)
    expect(routes.length).toBeGreaterThan(2)
    expect(sortRoutes(routes, 'climb')[0].climb).toBeLessThan(sortRoutes(routes, 'climb').at(-1)!.climb!)
    for (const route of routes) {
      expect(route.climb! - route.descent!).toBeGreaterThan(15)
      expect(route.climb! - route.descent!).toBeLessThan(50)
      expect(forks(route.path).length).toBeGreaterThan(5)
    }
    const back = await findTrailRoutes(tiles, layers, lake, unbc, signal)
    expect(Math.abs(back.routes[0].metres - routes[0].metres)).toBeLessThan(1)
    expect(Math.abs(back.routes[0].climb! - routes[0].descent!)).toBeLessThan(10)
  } finally {
    await file.close()
  }
})
