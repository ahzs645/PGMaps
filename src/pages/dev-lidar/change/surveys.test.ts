import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { surveyCrowns } from '@/lib/forestry/crowns'
import { treeReturns } from './layers'
import { cellHeights, decodeTile, gridCSV, parseScene, sceneParams, type Site } from './surveys'

function source(id: Site): Parameters<typeof decodeTile>[1] {
  return JSON.parse(
    gunzipSync(
      readFileSync(new URL('../../../../public/data/lidar/plumas/' + id + '.json.gz', import.meta.url)),
    ).toString(),
  )
}

describe('Plumas survey pairs', () => {
  it('keeps elevated samples at measured coordinates on the matching date', () => {
    const tile = decodeTile('forest', source('forest'))
    expect(tile.scans.map((scan) => treeReturns(scan.points, 1).length / 6)).toEqual([88605, 71596])
    const vertices = treeReturns(new Int16Array([1, 2, 3, 49, 250, -350, 410, 50]), 2)
    expect(vertices).toHaveLength(6)
    expect(vertices[0]).toBe(5)
    expect(vertices[1]).toBe(7)
    expect(vertices[2]).toBeCloseTo(8.2)
    expect(() => treeReturns(new Int16Array(3), 1)).toThrow(/Incomplete/)
  })
  it.each([
    ['forest', 1168613, 2657370, 39997],
    ['hillside', 669164, 2081890, 39996],
    ['open', 748471, 1770804, 40000],
  ] as const)('reads the measured %s tile and preserves missing coverage', (id, totalA, totalB, cells) => {
    const tile = decodeTile(id, source(id))
    expect(tile.scans.map((s) => s.total)).toEqual([totalA, totalB])
    expect(tile.cells).toBe(cells)
    for (const scan of tile.scans) {
      expect(scan.points.length).toBe(150000 * 4)
      expect(scan.trees.length).toBeGreaterThan(0)
      const { original, fitted, asymmetric } = surveyCrowns(scan)
      expect(asymmetric.stats.iou!).toBeGreaterThan(fitted.stats.iou!)
      expect(asymmetric.stats.precision!).toBeGreaterThan(fitted.stats.precision!)
      expect(asymmetric.trees.map((t) => t.slice(0, 4))).toEqual(fitted.trees.map((t) => t.slice(0, 4)))
      expect(asymmetric.trees.some((t) => t[5]?.branches.some((b) => b !== 1))).toBe(true)
      expect(fitted.stats.iou!).toBeGreaterThan(original.stats.iou! + 0.18)
      expect(fitted.stats.precision!).toBeGreaterThan(0.9)
      expect(fitted.stats.recall!).toBeGreaterThan(original.stats.recall!)
      expect(fitted.trees.slice(0, scan.trees.length).map((t) => t.slice(0, 4))).toEqual(
        scan.trees.map((t) => t.slice(0, 4)),
      )
      expect(
        fitted.trees.every(
          ([x, y, z, h, w]) =>
            Math.abs(x) < 100 && Math.abs(y) < 100 && Number.isFinite(z) && w >= 2 && w <= Math.min(12, h * 0.56),
        ),
      ).toBe(true)
      expect(scan.canopy.length).toBe(40000)
      expect(scan.ground.length).toBe(40401)
      const paired = scan.canopy.filter((_, i) => tile.scans.every((s) => s.canopy[i] >= 0))
      expect(paired).toHaveLength(cells)
      expect(scan.high).toBeCloseTo((100 * paired.filter((h) => h > 500).length) / cells, 1)
      expect(scan.low).toBeCloseTo((100 * paired.filter((h) => h >= 50 && h <= 500).length) / cells, 1)
    }
    const csv = gridCSV(tile).split('\n')
    expect(csv.length).toBe(40001)
    expect(csv[1]).toMatch(/^-99.5,-99.5,/)
    expect(csv.at(-1)).toMatch(/^99.5,99.5,/)
    expect(csv.slice(1).filter((line) => !line.endsWith(','))).toHaveLength(cells)
    const missing = tile.scans[0].canopy.findIndex((h, i) => h < 0 || tile.scans[1].canopy[i] < 0)
    if (missing !== -1) expect(cellHeights(tile, missing).change).toBeNull()
    const i = tile.scans[0].canopy.findIndex(
      (h, i) => h - tile.scans[1].canopy[i] > 500 && tile.scans[1].canopy[i] >= 0,
    )
    expect(cellHeights(tile, i).change).toBeLessThan(-5)
  })
  it('round-trips the model on each side independently of renderer and date', () => {
    const pair = [
      { flight: 1, surface: 'fit', crowns: 'original' },
      { flight: 1, surface: 'trees' },
    ] as const
    expect(parseScene(new URLSearchParams(sceneParams('forest', [...pair], 'split'))).pair).toEqual(pair)
    expect(parseScene(new URLSearchParams('leftCrowns=constructor')).pair[0].crowns).toBeUndefined()
  })
  it('rejects a swapped acquisition, mismatched site or truncated sample', () => {
    const data = source('forest')
    expect(() => decodeTile('open', data)).toThrow(/tile/)
    data.scans.reverse()
    expect(() => decodeTile('forest', data)).toThrow(/survey/)
    data.scans.reverse()
    data.scans[0].points = 'AAAA'
    expect(() => decodeTile('forest', data)).toThrow(/Incomplete/)
  })
  it('round trips same-flight comparisons and falls back safely on unknown choices', () => {
    const params = sceneParams(
      'hillside',
      [
        { flight: 0, surface: 'trees' },
        { flight: 0, surface: 'points' },
      ],
      'lens',
    )
    expect(parseScene(new URLSearchParams(params))).toEqual({
      site: 'hillside',
      mode: 'lens',
      pair: [
        { flight: 0, surface: 'trees' },
        { flight: 0, surface: 'points' },
      ],
    })
    expect(parseScene(new URLSearchParams('site=constructor&mode=bad&right=no-__proto__'))).toEqual(
      parseScene(new URLSearchParams()),
    )
  })
})

it('pins both Plumas demos to November 2021 and retains model choices when sharing a custom comparison', () => {
  const peaks = parseScene(new URLSearchParams('demo=crown-fit'))
  const shape = parseScene(new URLSearchParams('demo=crown-shape'))
  for (const demo of [peaks, shape]) {
    expect(demo.site).toBe('forest')
    expect(demo.mode).toBe('split')
    expect(demo.pair.every((view) => view.flight === 1 && view.surface === 'trees')).toBe(true)
    expect(parseScene(new URLSearchParams(sceneParams('open', demo.pair, 'lens')))).toEqual({
      ...demo,
      site: 'open',
      mode: 'lens',
    })
  }
  expect(peaks.pair[0].crowns).toBe('original')
  expect(shape.pair[1].crowns).toBe('asymmetric')
  expect(parseScene(new URLSearchParams('demo=unknown')).pair[0].surface).toBe('points')
})
