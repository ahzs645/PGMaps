import { describe, expect, it } from 'vitest'
import { voyageProfile } from './profileData'
import { clearance, DRAUGHT, DURATION, frameAt, track } from './voyage'

describe('Voyage GraphKit timeline', () => {
  it('aligns the cursor with video frames and preserves each source reading', () => {
    const { rows, nearest, yDomain } = voyageProfile(DRAUGHT)
    expect(rows[nearest(0)].x).toBe(0)
    expect(rows[nearest(DURATION)].x).toBe(DURATION)
    expect(yDomain[0]).toBe(0)
    for (const frame of [...track, frameAt(13 + 1 / 30)]) {
      const row = rows[nearest(frame.time)]
      expect(row.x).toBeCloseTo(frame.time)
      expect(row.depth).toBeCloseTo(frame.depth)
      expect(row.level).toBeCloseTo(frame.level)
      expect(row.clearance).toBeCloseTo(clearance(frame, DRAUGHT))
    }
  })

  it('extends below the contact line without moving the water level, depth or time', () => {
    const profile = voyageProfile(17)
    const index = profile.nearest(12.5)
    const { x, depth, level, clearance } = profile.rows[index]
    expect({ x, depth, level }).toEqual({ x: 12.5, depth: 11.7, level: 4.6 })
    expect(clearance).toBeCloseTo(-0.7)
    expect(profile.yDomain[0]).toBeLessThanOrEqual(Math.min(...profile.rows.map((row) => row.clearance)))
  })
})
