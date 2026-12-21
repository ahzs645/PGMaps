import { open } from 'node:fs/promises'
import { Compression } from 'pmtiles'
import { expect, it, vi } from 'vitest'
import { haversineKm } from '../geo'
import { boundedGunzip, miniMapDirectory, type MiniAppLayer } from './miniApp'
import { hikingDirection, isLoopLayer, prepareLoopSearch } from './trailLoop'
import { buildLoopSearch, type LoopLine, type Point } from './trailLoopGraph'
import { pickLoopSection } from './loopSuggestion'
import { openTrailTiles, type TrailTiles } from './trailTiles'

const a: Point = [0, 0],
  b: Point = [0.002, 0],
  c: Point = [0.002, 0.002],
  d: Point = [0, 0.002]
const way = (name: string, path: Point[], direction: LoopLine['direction'] = 0): LoopLine => ({ name, path, direction })
const ring = way('Lake', [a, b, c, d, a])
function distance(path: Point[]) {
  return path.reduce(
    (sum, [lng, lat], i) => (i ? sum + haversineKm(lat, lng, path[i - 1][1], path[i - 1][0]) * 1000 : 0),
    0,
  )
}

it('starts on the line itself, preserves bends and returns to exactly the same point', () => {
  const [loop] = buildLoopSearch([ring], [0.001, -0.0001], 900)()
  expect(loop.path[0]).toEqual([0.001, 0])
  expect(loop.path.at(-1)).toEqual(loop.path[0])
  expect(loop.startDistance).toBeCloseTo(11.12, 1)
  expect(loop.metres).toBeCloseTo(distance(loop.path), 0)
  expect(loop.minutes).toBe(13)
  expect(loop.approachMetres).toBe(0)
  expect(loop.names).toEqual(['Lake'])
})

it('joins a mapped endpoint close to a segment, but rejects a gap, a clipped end, or a mere crossing', () => {
  const base = way('Base', [
    [-0.001, 0],
    [0.003, 0],
  ])
  const top = way('Top', [[0, 0.00002], d, c, b])
  expect(buildLoopSearch([base, top], a, 900)()[0].names.sort()).toEqual(['Base', 'Top'])
  for (const other of [
    { ...top, startClipped: true },
    way('Gap', [[0, 0.00006], d, c, b]),
    way('Bridge', [[0, -0.001], d, c, b]),
  ]) {
    expect(buildLoopSearch([base, other], a, 900)()).toEqual([])
  }
})

it('respects permitted directions, counts the shared approach twice and never closes a dead end', () => {
  const trailhead: Point = [-0.0005, 0]
  const approach = way('Entrance', [trailhead, a])
  const [loop] = buildLoopSearch([approach, { ...ring, direction: -1 }], trailhead, 1000)()
  expect(loop.path).toEqual([trailhead, a, d, c, b, a, trailhead])
  expect(loop.approachMetres).toBeCloseTo(distance([trailhead, a]), 0)
  expect(loop.metres).toBeCloseTo(distance(loop.path), 0)
  expect(buildLoopSearch([way('First', [a, b, c], 1), way('Second', [a, d, c], 1)], a, 900)()).toEqual([])
  const simple = way('Line', [a, b, c])
  expect(buildLoopSearch([simple, simple], a, 900)()).toEqual([])
  expect(() => buildLoopSearch([ring], [1, 1], 900)).toThrow(/250 m/)
  expect(buildLoopSearch([ring], a, 2000)()).toEqual([])
})

it('offers distinct alternatives without counting the reverse or a second starting point', () => {
  const lines = [ring, way('West', [a, [-0.002, 0], [-0.002, -0.002], [0, -0.002], a])]
  const options = buildLoopSearch(lines, a, 900)()
  expect(options).toHaveLength(2)
  expect(options[0].names).not.toEqual(options[1].names)
  expect(buildLoopSearch([ring, ring], a, 900)()).toHaveLength(1)
})

it('routes through the exact stretch even when several trails have the same name and none of the top three use it', () => {
  const lines = [1, -1].flatMap((x) =>
    [1, -1].map((y) =>
      way('Lookout', [a, [x * 0.002, y * 0.0002], [x * 0.002, y * 0.002], [x * 0.0002, y * 0.002], a]),
    ),
  )
  const search = buildLoopSearch(lines, a, 860)
  const initial = search()
  expect(initial).toHaveLength(3)
  const ids = new Set(initial.flatMap((loop) => loop.sections.flatMap((s) => s.edges)))
  const via = search.sections().find((part) => part.edges.every((id) => !ids.has(id)))!
  const options = search([], [via])
  expect(options).toHaveLength(1)
  expect(options[0].path).toContainEqual(via.path[1])
  expect(search([via], [via])).toEqual([])
  expect(search([], [via, initial[0].sections[0]])).toEqual([])
})

it('requires the full highlighted stretch across tile splits, preserves one-way rules and refuses disconnected trails', () => {
  const mid: Point = [0.001, 0]
  const island = way('Island', [
    [0.003, 0],
    [0.004, 0],
  ])
  const lines = [way('North', [a, mid], 1), way('North', [mid, b], 1), way('Return', [b, c, d, a]), island]
  const search = buildLoopSearch(lines, a, 900)
  const [north, back, unreachable] = search.sections()
  expect(north.edges).toHaveLength(2)
  expect(north.path).toEqual([a, mid, b])
  expect(search([], [north, back])[0].path).toEqual([a, mid, b, c, d, a])
  expect(search([back], [north])).toEqual([])
  expect(search([], [unreachable])).toEqual([])
  const blocked = buildLoopSearch([lines[0], lines[1], way('Return', [b, c, d, a], -1)], a, 900)
  expect(blocked([], [blocked.sections()[0]])).toEqual([])
})

it('picks a bend, excludes it in both directions and restores the original options on undo', () => {
  const west = way('Lake', [a, [-0.002, 0], [-0.002, 0.002], d])
  const search = buildLoopSearch([ring, west], a, 900)
  const initial = search()
  expect(initial).toHaveLength(2)
  const east = initial.find((loop) => loop.path.includes(c))!
  const part = pickLoopSection(east, [0.00201, 0.001], 16)!
  expect(part.path).toContainEqual(b)
  expect(part.path).toContainEqual(c)
  expect(pickLoopSection(east, [0.001, 0.001], 16)).toBeUndefined()
  const rerouted = search([part])
  expect(rerouted).toHaveLength(1)
  expect(rerouted[0].names).toEqual(['Lake'])
  expect(rerouted[0].path).not.toContainEqual(b)
  const shared = pickLoopSection(rerouted[0], [0, 0.001], 16)!
  expect(search([part, shared])).toEqual([])
  expect(search([shared])).toEqual([])
  expect(search()).toEqual(initial)
})

it('omits inactive, non-walking, restricted and explicitly closed features', () => {
  const layer: MiniAppLayer = {
    id: 'offline',
    label: 'Trails',
    geometry: 'line',
    visible: true,
    count: 1,
    color: '#123456',
    hiking: true,
  }
  expect(isLoopLayer(layer)).toBe(true)
  expect(isLoopLayer({ ...layer, geometry: 'point' })).toBe(false)
  for (const id of ['fsr', 'restricted', 'heritage', 'review', 'trailforks-overview', 'cycling'])
    expect(isLoopLayer({ ...layer, id })).toBe(false)
  const trail = (data: object) => JSON.stringify({ at: a, ...data })
  const blocked: Parameters<typeof hikingDirection>[0][] = [
    { activities: 'Mountain biking' },
    { access: 'private' },
    { closed: true },
    { foot: 'no' },
    { trail: trail({ route: 'Chair lift' }) },
    { trail: trail({ description: 'Offline snapshot: restricted' }) },
    { trail: trail({ direction: 'Downhill only' }) },
  ]
  for (const props of blocked) {
    expect(hikingDirection(props)).toBeUndefined()
  }
  expect(
    hikingDirection({ activities: 'Hiking, Mountain biking', trail: trail({ direction: 'Both directions' }) }),
  ).toBe(0)
  expect(hikingDirection({ oneway: 1 })).toBe(1)
  expect(hikingDirection({ direction: 'Reverse' })).toBe(-1)
})

it('checks input before opening the archive and stops reading immediately on cancellation', async () => {
  const controller = new AbortController()
  const getZxy = vi.fn(async () => {
    controller.abort()
  })
  const tiles = { archive: { getZxy }, minZoom: 0, maxZoom: 12 } as unknown as TrailTiles
  const run = (minutes: number) => prepareLoopSearch(tiles, ['offline'], a, { minutes }, controller.signal)
  await expect(run(1)).rejects.toThrow(/10–180/)
  await expect(run(181)).rejects.toThrow(/10–180/)
  await expect(run(Number.NaN)).rejects.toThrow(/10–180/)
  expect(getZxy).not.toHaveBeenCalled()
  await expect(run(45)).rejects.toThrow(/Cancelled/)
  await expect(run(45)).rejects.toThrow(/Cancelled/)
  expect(getZxy).toHaveBeenCalledTimes(1)
})

// Optional private-package smoke test. Read the local ZIP in ranges, as on
// mobile, without checking any licensed archive or trail geometries into git.
const zip = process.env.PGMAPS_TRAIL_ZIP
it.skipIf(!zip)('plans distance, time and alternative walks in the BC trail package', async () => {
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
    const origin: Point = [-122.82108, 53.88722]
    const { signal } = new AbortController()
    const search = await prepareLoopSearch(tiles, layers, origin, { metres: 3000 }, signal)
    const [loop, other] = search()
    expect(loop.path[0]).toEqual(loop.path.at(-1))
    expect(loop.startDistance).toBeLessThan(100)
    expect(loop.metres).toBeGreaterThan(2700)
    expect(loop.metres).toBeLessThan(3300)
    expect(Math.abs(loop.metres - distance(loop.path))).toBeLessThan(3)
    expect((await prepareLoopSearch(tiles, layers, origin, { minutes: 45 }, signal))()).toEqual(search())
    expect(other.path).not.toEqual(loop.path)
    expect(other.path[0]).toEqual(other.path.at(-1))
    const avoid = loop.sections.find(
      (part) => !other.sections.some((next) => next.edges.some((id) => part.edges.includes(id))),
    )!
    expect(avoid).toBeDefined()
    const wanted = search.sections().find((part) => part.edges.includes(avoid.edges[0]))!
    const through = search([], [wanted])
    expect(through.length).toBeGreaterThan(0)
    for (const route of through) {
      const walked = new Set(route.sections.flatMap((section) => section.edges))
      expect(wanted.edges.every((id) => walked.has(id))).toBe(true)
    }
    const alternatives = search([avoid])
    expect(alternatives.length).toBeGreaterThan(0)
    expect(alternatives.length).toBeLessThanOrEqual(3)
    for (const route of alternatives)
      expect(route.sections.flatMap((section) => section.edges).some((id) => avoid.edges.includes(id))).toBe(false)

    // A very short first request must not limit later walks to the first
    // few tiles. The same graph resolves edits even after an impossible goal.
    const reads = vi.spyOn(tiles.archive, 'getZxy')
    const adjust = await prepareLoopSearch(tiles, layers, origin, { metres: 500 }, signal)
    const count = reads.mock.calls.length
    expect(count).toBeLessThanOrEqual(25)
    const longer = adjust([], [], 3000)
    expect(longer.length).toBeGreaterThan(1)
    const required = adjust.sections().find((part) => part.edges.includes(longer[0].sections[0].edges[0]))!
    const via = adjust([], [required], 3000)
    expect(via.length).toBeGreaterThan(0)
    adjust([], [required], 500)
    expect(adjust([], [required], 3000)).toEqual(via)
    expect(reads).toHaveBeenCalledTimes(count)
    reads.mockRestore()
  } finally {
    await file.close()
  }
})
