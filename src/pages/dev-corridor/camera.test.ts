import './surveyFixtures'
import { describe, expect, it } from 'vitest'
import { flightAt, path } from './camera'
import { readFileSync } from 'node:fs'

const scan: { crowns: number[][]; minHeight: number; minReturns: number } = JSON.parse(
  readFileSync(new URL('./canopy.json', import.meta.url), 'utf8'),
)

describe('Prince George camera and vegetation', () => {
  it('passes each support continuously and stops at the terminal point', () => {
    const run = { kind: 'spans' as const, from: 1, across: false }
    for (let i = 2; i < path.length; i++) {
      const t = (path[i].metres - path[1].metres - 0.13 * path[1].span!) / 96
      const before = flightAt(run, t - 0.001)
      const after = flightAt(run, t + 0.001)
      expect(before.index).toBe(i - 1)
      expect(after.index).toBe(i)
      expect(before.pose.center[0]).toBeCloseTo(after.pose.center[0], 4)
      expect(before.pose.center[1]).toBeCloseTo(after.pose.center[1], 4)
      expect(Math.cos(((before.pose.bearing - after.pose.bearing) * Math.PI) / 180)).toBeCloseTo(1)
    }
    expect(flightAt(run, 400)).toMatchObject({ finished: true, index: 24, pose: { center: path[24].point } })
    expect(flightAt({ ...run, across: true }, 0).pose.bearing).toBeCloseTo(path[1].bearing + 90)
  })
  it('orbits a fixed mapped tower exactly once', () => {
    const orbit = { kind: 'orbit' as const, from: 3, across: false }
    const a = flightAt(orbit, 0),
      b = flightAt(orbit, 11),
      c = flightAt(orbit, 26)
    expect(a.pose.center).toEqual(path[3].point)
    expect(c.pose.center).toEqual(a.pose.center)
    expect(b.pose.bearing - a.pose.bearing).toBeCloseTo(180)
    expect(c.pose.bearing - a.pose.bearing).toBeCloseTo(360)
    expect(c.finished).toBe(true)
  })
  it('keeps canopy observations inside the scanned strip and outside the line mask', () => {
    expect(scan.crowns).toHaveLength(4746)
    expect(
      scan.crowns.every(
        ([x, y, h, n]) =>
          x >= -122.84974 &&
          x <= -122.82513 &&
          y >= 53.79148 &&
          y <= 53.7937 &&
          Math.abs(y - 53.79259) > 0.00013 &&
          h >= scan.minHeight &&
          n >= scan.minReturns,
      ),
    ).toBe(true)
  })
})
