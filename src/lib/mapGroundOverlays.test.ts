import { describe, expect, it } from 'vitest'
import { FOREST_SLOPE_CLASSES, NO_GROUND, parseGround, serializeGround } from './mapGroundOverlays'

describe('ground overlays', () => {
  it('opens on what was left on, and on nothing when the stored text is not ours', () => {
    const shown = { relief: true, contours: false, slope: true }
    expect(parseGround(serializeGround(shown))).toEqual(shown)
    for (const text of [null, '', '{', '{"relief":true}', '["other"]']) expect(parseGround(text)).toEqual(NO_GROUND)
  })

  it('breaks the slope at 30 and 45 percent, in degrees', () => {
    expect(FOREST_SLOPE_CLASSES.map(({ min, max }) => [min, max].map((d) => d && Number(d.toFixed(1))))).toEqual([
      [16.7, 24.2],
      [24.2, undefined],
    ])
    expect(FOREST_SLOPE_CLASSES.map((c) => c.label)).toEqual(['30 to 45%', 'Over 45%'])
  })
})
