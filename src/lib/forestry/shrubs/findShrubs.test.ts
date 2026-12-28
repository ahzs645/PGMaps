import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  SHRUB_CELL,
  VIDEO_RULE,
  bcShrubRule,
  fillToRecorded,
  findShrubs,
  gridFromPicture,
  isHeldOut,
  plotShrubPercent,
  scoreShrubRule,
  type ShrubGrid,
  type ShrubPlots,
} from './findShrubs'

const grid = (cells: Array<[height: number, ndvi: number, inside?: 0 | 1]>): ShrubGrid => ({
  width: cells.length,
  height: 1,
  heights: Float32Array.from(cells, ([height]) => height),
  ndvi: Float32Array.from(cells, ([, ndvi]) => ndvi),
  inside: Uint8Array.from(cells, ([, , inside]) => inside ?? 1),
})

describe('finding shrubs in a polygon', () => {
  const patch = grid([
    [0, 0.2],
    [0.25, 0.75],
    [0.5, 0.3],
    [3, 0.8],
    [5, 0.8],
    [2, 0.9, 0],
    [Number.NaN, 0.9],
  ])

  it('sorts cells by height, then adds low green ground only where the rule asks', () => {
    const { none, low, laser, tree, green } = SHRUB_CELL
    expect([...findShrubs(patch, { ...VIDEO_RULE, greenNdvi: null }).cells]).toEqual([
      low,
      low,
      laser,
      laser,
      tree,
      none,
      none,
    ])
    const found = findShrubs(patch, VIDEO_RULE)
    expect([...found.cells]).toEqual([low, green, laser, laser, tree, none, none])
    // Shares are of the five cells inside with a reading.
    expect(found.readCells).toBe(5)
    expect(found.shrubPercent).toBeCloseTo(60)
    expect(found.greenPercent).toBeCloseTo(20)
    expect(found.treePercent).toBeCloseTo(20)
  })

  it('answers nothing for a polygon without readings', () => {
    expect(findShrubs(grid([[Number.NaN, 0.5]]), VIDEO_RULE).shrubPercent).toBe(0)
  })

  it('raises the ceiling for tall alder and leaves it for low or unrecorded heights', () => {
    expect(bcShrubRule(7)).toEqual({ floorMeters: 1, ceilingMeters: 21, greenNdvi: null })
    expect(bcShrubRule(0.5).ceilingMeters).toBe(5)
    expect(bcShrubRule(null).ceilingMeters).toBe(5)
  })
})

describe('filling up to the recorded percentage', () => {
  const patch = grid([
    [0.1, 0.9],
    [0.5, 0.3],
    [0.5, 0.7],
    [0.75, 0.2],
    [2, 0.6],
  ])
  const found = findShrubs(patch, bcShrubRule(1))

  it('takes the tallest low cells first, the greener of two as tall', () => {
    expect([...fillToRecorded(patch, found, 60).cells]).toEqual([1, 1, 5, 5, 3])
  })

  it('never puts shrub on bare ground to reach the number, and says what it reached', () => {
    const full = fillToRecorded(patch, found, 100)
    expect(full.cells[0]).toBe(SHRUB_CELL.low)
    expect(full.shrubPercent).toBeCloseTo(80)
  })

  it('takes nothing away where the laser already found more', () => {
    expect(fillToRecorded(patch, found, 10)).toBe(found)
  })
})

it('reads the example pictures’ bytes back', () => {
  const read = gridFromPicture(3, 1, Uint8Array.from([25, 150, 255, 255, 255, 200, 255, 255, 0, 0, 0, 255]))
  expect(read.heights[0]).toBeCloseTo(2.5)
  expect(read.ndvi[0]).toBeCloseTo(0.6)
  expect(read.heights[1]).toBeNaN()
  expect([...read.inside]).toEqual([1, 1, 0])
})

describe('scored on real BC polygons', () => {
  const data = JSON.parse(
    readFileSync(new URL('../../../../public/data/forestry-shrubs/plots.json', import.meta.url), 'utf8'),
  ) as ShrubPlots
  const held = data.plots.filter(isHeldOut)
  const score = (ruleFor: Parameters<typeof scoreShrubRule>[1]) => scoreShrubRule(held, ruleFor, data)!

  it('counts every cell once, whatever the rule', () => {
    for (const plot of data.plots) {
      expect(plot.heights.reduce((total, count) => total + count, 0)).toBe(plot.cells)
      expect(plotShrubPercent(plot, { floorMeters: 0, ceilingMeters: 15, greenNdvi: null }, data)).toBeLessThanOrEqual(
        100,
      )
    }
    expect(data.examples.every((id) => data.plots.some((plot) => plot.id === id))).toBe(true)
  })

  it('agrees with the inventory better by the BC rule than by guessing, the laser band or the video’s rule', () => {
    const bc = score((plot) => bcShrubRule(plot.recordedHeightMeters))
    const laser = score(() => ({ ...VIDEO_RULE, greenNdvi: null }))
    const video = score(() => VIDEO_RULE)
    expect(held.length).toBeGreaterThanOrEqual(15)
    expect(bc.meanMiss).toBeLessThan(laser.meanMiss)
    expect(laser.meanMiss).toBeLessThan(video.meanMiss)
    expect(bc.meanMiss).toBeLessThan(0.8 * bc.guessMiss)
    expect(bc.correlation).toBeGreaterThan(0.7)
  })
})
