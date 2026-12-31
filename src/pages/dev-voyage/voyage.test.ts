import { describe, expect, it } from 'vitest'
import { clearance, clock, DRAUGHT, DURATION, frameAt, route, track } from './voyage'

describe('Scheldt voyage', () => {
  it.each([
    [0, 12.1, 167, 15.6, 3.9, 13.6],
    [12.5, 13.3, 111, 11.7, 4.6, 10.4],
    [13.6, 13.2, 129, 10.6, 4.7, 9.4],
    [15, 12.3, 206, 22.5, 4.8, 21.4],
    [22.5, 2.1, 268, 12.3, 5.6, 12],
    [25.8, 0.4, 272, 15.8, 6, 15.9],
  ])('matches the instruments at %s s', (time, speed, heading, depth, level, expected) => {
    const frame = frameAt(time)
    expect(frame.depth).toBeCloseTo(depth)
    expect(frame.level).toBeCloseTo(level)
    expect(frame.speed).toBeCloseTo(speed, 1)
    expect(Math.round(frame.heading)).toBe(heading)
    expect(clearance(frame, DRAUGHT)).toBeCloseTo(expected)
  })

  it('interpolates independently of playback order and clamps seeks to the clip', () => {
    expect(frameAt(40)).toEqual(frameAt(DURATION))
    expect(frameAt(-1)).toEqual(frameAt(0))
    expect(frameAt(0.25).depth).toBeCloseTo(16.15)
    expect(clock(DURATION)).toBe('0:25.8')
    expect(route[0]).toEqual(track[0])
    expect(route[route.length - 1]).toEqual(track[track.length - 1])
    for (const [i, point] of route.entries()) {
      expect(point.x).toBeGreaterThan(240)
      expect(point.x).toBeLessThan(880)
      expect(point.y).toBeGreaterThan(0)
      expect(point.y).toBeLessThan(640)
      if (i) expect(point.time).toBeGreaterThan(route[i - 1].time)
    }
  })

  it('preserves contact and negative clearance when the draught changes', () => {
    const shallow = frameAt(13.6)
    expect(clearance(shallow, 15.3)).toBeCloseTo(0)
    expect(clearance(shallow, 16.3)).toBeCloseTo(-1)
    expect(clearance(shallow, DRAUGHT)).toBeCloseTo(Math.min(...track.map((frame) => clearance(frame, DRAUGHT))))
  })
})
