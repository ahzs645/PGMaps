import { describe, it, expect } from 'vitest'
import { crownFootprint, crownCell, scoreCrowns, reconstructCrowns, surveyCrowns } from './crowns'
import { crownAt } from './crownProfile'
import type { Crown } from './forestScene'

const size = 31
function grid(trees: Crown[] = []) {
  const canopy = new Int16Array(size * size)
  const ground = new Int16Array((size + 1) ** 2).fill(250)
  function add(east: number, north: number, radius: number) {
    for (let i = 0; i < canopy.length; i++) {
      const d = Math.hypot((i % size) - 15 - east, Math.floor(i / size) - 15 - north)
      if (d <= radius) canopy[i] = Math.round(2400 - d * 200)
    }
  }
  return { canopy, ground, trees, add }
}

describe('shared crown reconstruction', () => {
  it('preserves survey peaks, adds separated maxima once and estimates different widths', () => {
    const scan = grid([[-6, -4, 2.5, 22, 3]])
    scan.add(-6, -4, 4)
    scan.add(6, 4, 2)
    const raw = structuredClone(scan.trees)
    const { fitted, original } = surveyCrowns(scan)
    expect(original.trees).toEqual(raw)
    expect(scan.trees).toEqual(raw)
    expect(fitted.trees).toEqual([
      [-6, -4, 2.5, 22, 8],
      [6, 4, 2.5, 22, 4],
    ])
    expect(fitted.stats.iou).toBe(1)
    expect(reconstructCrowns(scan)).toEqual(fitted.trees)
    expect(surveyCrowns(scan).fitted).toBe(fitted)
  })
  it('rejects isolated spikes, flat surfaces and candidates without a supported base', () => {
    const scan = grid()
    scan.canopy[230] = 7100
    expect(reconstructCrowns(scan)).toEqual([])
    scan.canopy.fill(1800)
    expect(reconstructCrowns(scan)).toEqual([])
    scan.canopy.fill(0)
    scan.add(0, 0, 3)
    scan.ground[15 * (size + 1) + 15] = -32768
    expect(reconstructCrowns(scan)).toEqual([])
    expect(() => reconstructCrowns({ ...scan, ground: new Int16Array(1) })).toThrow('terrain')
  })
  it('ignores missing cells, counts overlapping disks once and clips at the edge', () => {
    const tree: Crown = [-1, -1, 0, 12, 2]
    const footprint = crownFootprint([tree, tree], 3)
    expect([...footprint]).toEqual([1, 1, 0, 1, 0, 0, 0, 0, 0])
    const canopy = Int16Array.of(600, 500, 0, -100, 900, 0, 0, 0, -32768)
    const result = scoreCrowns(canopy, footprint)
    expect(result).toMatchObject({ valid: 7, high: 2, model: 2, both: 1, recall: 0.5, precision: 0.5, iou: 1 / 3 })
    expect(Array.from(canopy, (z, k) => crownCell(z, footprint[k]))).toEqual([
      'matched',
      'excess',
      'low',
      'missing',
      'missed',
      'low',
      'low',
      'low',
      'missing',
    ])
    expect(scoreCrowns(new Int16Array(1).fill(-1), new Uint8Array(1)).iou).toBeNull()
    expect(() => scoreCrowns(canopy, new Uint8Array())).toThrow('Mismatched')
  })
})

describe('directional crowns', () => {
  it('follows a northward extension, preserves the peak and does not bridge a south gap', () => {
    const scan = grid([[0, 0, 2.5, 24, 4]])
    scan.add(0, 0, 2)
    scan.add(0, 2, 3)
    const { asymmetric, fitted } = surveyCrowns(scan)
    const tree = asymmetric.trees[0]
    const profile = tree[5]!
    expect(tree.slice(0, 4)).toEqual(fitted.trees[0].slice(0, 4))
    expect(profile.reach[2]).toBeGreaterThan(1.8 * profile.reach[6])
    const mask = crownFootprint([tree], size)
    expect(mask[20 * size + 15]).toBe(1)
    expect(crownAt([tree], 0, 5)).toBe(0)
    expect(crownAt([tree], 0, -4)).toBe(-1)
    expect(mask[11 * size + 15]).toBe(0)
    expect(profile.samples).toBe(0)
    expect(profile.branches.every((v) => v === 1)).toBe(true)
    expect(asymmetric.stats.iou!).toBeGreaterThan(fitted.stats.iou!)
  })
  it('keeps weak sectors circular and returns at the trunk or outside the crown unassigned', () => {
    const scan = grid([[0, 0, 1, 24, 5]])
    scan.canopy.fill(-1)
    const points = Int16Array.of(0, 0, 1600, 1500, 310, 0, 1600, 1500)
    const tree = surveyCrowns({ ...scan, points }).asymmetric.trees[0]
    expect(tree[5]?.reach.every((v) => v === 1)).toBe(true)
    expect(tree[5]?.samples).toBe(0)
    expect(tree[4]).toBe(2)
  })
  it('uses the measured height band and bearing, assigning each echo once even where crowns overlap', () => {
    const scan = grid([
      [0, 0, 2.5, 24, 8],
      [4, 0, 2.5, 24, 8],
    ])
    scan.add(0, 0, 4)
    scan.add(4, 0, 4)
    const echoes = Array.from({ length: 12 }, () => [
      180, 0, 1650, 1400, -45, 0, 1650, 1400, 40, 0, 2250, 2000, -220, 0, 2250, 2000, 80, 0, 440, 190,
    ]).flat()
    const points = Int16Array.from(echoes)
    const { asymmetric } = surveyCrowns({ ...scan, points })
    const p = asymmetric.trees[0][5]!
    expect(p.samples).toBe(48)
    expect(asymmetric.trees[1][5]?.samples).toBe(0)
    expect(p.branches.slice(0, 8).every((v) => v === 1)).toBe(true)
    expect(p.branches[8]).toBeGreaterThan(p.branches[12])
    expect(p.branches[16]).toBeLessThan(p.branches[20])
    expect(Array.from(points)).toEqual(echoes)
  })
})
