import { applyCrownReviews, reviewQueue, suggestOutline } from '@/lib/forestry/crownReview'
import { crownStand, surveyPackage, surveySource } from '@/lib/forestry/forestScene'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { surveyCrowns } from '@/lib/forestry/crowns'
import { timeDemos, timeDemoFor } from './demos'
import { tileStand, returnStyle, heightComparison, insideTile } from './tileStand'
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

describe('time comparisons', () => {
  it.each(timeDemos)('keeps $id on the selected tile through sharing and swap', ({ id, pair }) => {
    const scene = parseScene(new URLSearchParams({ demo: id, site: 'hillside' }))
    expect(scene).toEqual({ site: 'hillside', mode: 'split', pair })
    const [a, b] = scene.pair
    const restored = parseScene(new URLSearchParams(sceneParams(scene.site, [b, a], 'lens')))
    expect(restored).toEqual({ site: 'hillside', mode: 'lens', pair: [b, a] })
    expect(timeDemoFor(restored.pair)?.id).toBe(id)
    expect(a.flight === b.flight).toBe(id !== 'wildfire')
    expect(a.image === b.image).toBe(id === 'harvest')
  })
  it('uses detailed local crowns and keeps both measured point clouds in place when recolouring', () => {
    const tile = decodeTile('forest', source('forest'))
    const { pair } = parseScene(new URLSearchParams({ demo: 'wildfire' }))
    const counts = pair.map((view) => {
      const scan = tile.scans[view.flight],
        stand = tileStand(scan, view)
      expect(stand.trees).toBe(surveyCrowns(scan).asymmetric.trees)
      const { outside, unsupported, tall, low } = stand.evidence()
      const base = treeReturns(scan.points, 1)
      for (const mode of ['crowns', 'change'] as const) {
        const inspect = treeReturns(scan.points, 1, returnStyle(tile, view, mode))
        expect(inspect.length).toBe(base.length)
        let moved = 0
        for (let i = 0; i < base.length; i += 6)
          if (inspect[i] !== base[i] || inspect[i + 1] !== base[i + 1] || inspect[i + 2] !== base[i + 2]) moved++
        expect(moved).toBe(0)
      }
      return [stand.trees.length, unsupported, tall + low, outside, heightComparison(tile, view.flight).count]
    })
    expect(counts).toEqual([
      [380, 0, 88605, 8837, 5643],
      [350, 0, 71596, 6818, 133],
    ])
  })
  it('removes only modelled stems in the cut, preserves measurements and assigns edges once', () => {
    const tile = decodeTile('forest', source('forest'))
    const { pair } = parseScene(new URLSearchParams({ demo: 'harvest' }))
    const [before, after] = pair.map((v) => tileStand(tile.scans[v.flight], v))
    expect(before.trees).toHaveLength(380)
    expect(after.removed).toBe(95)
    expect(after.trees).toEqual(before.trees.filter(([x, y]) => Math.max(Math.abs(x), Math.abs(y)) >= 50))
    expect(after.evidence().tall).toBe(before.evidence().tall)
    expect(after.evidence().outside).toBeGreaterThan(before.evidence().outside)
    expect(insideTile(-100, -100)).toBe(true)
    expect(insideTile(100, 0)).toBe(false)
    expect(insideTile(0, 100)).toBe(false)
  })
})

describe('Plumas reviewer and reconstruction', () => {
  it('keeps the full-density queue with the correct flight and uses accepted geometry in both render paths', () => {
    const tile = decodeTile('forest', source('forest'))
    const [a, b] = tile.scans
    const queue = reviewQueue(a.proposals, b.proposals)
    expect([a, b].map((s) => s.proposals.filter((p) => p.kind === 'top').length)).toEqual([141, 131])
    expect([a, b].map((s) => s.proposals.filter((p) => p.kind === 'column').length)).toEqual([171, 251])
    expect(queue.filter((q) => q.priority && q.proposal.kind === 'top')).toHaveLength(40)
    expect(queue.filter((q) => q.priority && q.proposal.kind === 'column')).toHaveLength(20)
    const { id, proposal } = queue.find(
      (q) => q.proposal.kind === 'top' && q.proposal.x === -9.25 && q.proposal.y === 10.25,
    )!
    const baseline = surveyCrowns(a).asymmetric.trees
    const outline = suggestOutline(proposal, a.points)
    outline.radii[0] = 2.7
    const review = applyCrownReviews(a, baseline, { [id]: { status: 'accepted', outline } })
    const scan = { ...a, review }
    const stand = tileStand(scan, { flight: 0, surface: 'trees', crowns: 'reviewed' })
    expect(stand.trees).toHaveLength(381)
    expect(tileStand(scan, { flight: 0, surface: 'trees', crowns: 'asymmetric' }).trees).toHaveLength(380)
    expect(tileStand(b, { flight: 1, surface: 'trees', crowns: 'reviewed' }).trees).toHaveLength(350)
    const added = stand.trees[380]
    expect(added[5]!.samples).toBeGreaterThan(0)
    expect(stand.assignment()).toBe(review.assignment)
    const native = crownStand(tile.site, stand.trees)
    expect(native[380].profile).toBe(added[5])
    expect((native[380].profile!.reach[0] * added[4]) / 2).toBeCloseTo(2.7)
    const smart = surveySource(tile.site, tile.z, { ...scan, trees: stand.trees })
    expect(smart.survey.points).toBe(a.points)
    const { trees } = surveyPackage(
      smart,
      { position: [0, 0, tile.z], bearingDegrees: 0, pitchDegrees: 0, verticalFovDegrees: 58 },
      false,
    )
    expect(trees.count).toBe(381)
    expect(trees.profiles).toHaveLength(381 * 32)
    expect(trees.profiles?.slice(-32, -24)).toEqual(added[5]?.reach)
    expect(trees.profiles?.slice(-24)).toEqual(added[5]?.branches)
    const pair = [
      { flight: 0, surface: 'trees', crowns: 'reviewed' },
      { flight: 1, surface: 'fit', crowns: 'reviewed' },
    ] as const
    expect(parseScene(new URLSearchParams(sceneParams('forest', [...pair], 'split'))).pair).toEqual(pair)
  })
  it('handles pre-review survey files and rejects a column with a fabricated height', () => {
    const old = source('open')
    delete old.scans[0].proposals
    expect(decodeTile('open', old).scans[0].proposals).toEqual([])
    const bad = source('forest')
    Object.assign(bad.scans[0].proposals!.find((p) => p.kind === 'column')!, { height: 12 })
    expect(() => decodeTile('forest', bad)).toThrow(/Unexpected survey/)
  })
})
