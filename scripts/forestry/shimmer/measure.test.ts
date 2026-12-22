import { describe, expect, it } from 'vitest'
import { blinkShare, changeShare, meanError, shownBrightness, excessShare } from './measure'

const frame = (...values: number[]) => Uint8Array.from(values)

describe('measuring shimmer', () => {
  it('counts a pixel that changes, and only once it is noticeable', () => {
    expect(changeShare([frame(0, 0, 0, 0), frame(0, 23, 24, 200)])).toBe(0.5)
    expect(changeShare([frame(1, 2)])).toBe(0)
  })

  it('tells a speck that comes and goes from something moving past', () => {
    expect(blinkShare([frame(10), frame(90), frame(10)])).toBe(1)
    expect(blinkShare([frame(90), frame(10), frame(90)])).toBe(1)
    // An edge going by brightens the pixel and leaves it bright.
    expect(blinkShare([frame(10), frame(90), frame(90)])).toBe(0)
    expect(blinkShare([frame(10), frame(50), frame(90)])).toBe(0)
  })

  it('takes out what the reference changes too', () => {
    const moving = [frame(10, 10), frame(90, 10)]
    expect(excessShare(moving, moving)).toBe(0)
    expect(excessShare([frame(10, 10), frame(90, 60)], moving)).toBe(0.5)
    // Neither a steady error nor a blurred edge is shimmer.
    expect(excessShare([frame(30, 10), frame(60, 10)], moving)).toBe(0)
    expect(excessShare([frame(40, 40), frame(120, 40)], moving)).toBe(0)
  })

  it('measures each frame against the same frame of the reference', () => {
    expect(meanError([frame(0, 10), frame(4, 4)], [frame(0, 0), frame(0, 0)])).toBe(4.5)
    expect(() => meanError([frame(0)], [])).toThrow('same frames')
  })

  it('averages a finer drawing down to the size it is shown', () => {
    const white = [255, 255, 255, 255]
    const black = [0, 0, 0, 255]
    expect([...shownBrightness(Uint8Array.from([...white, ...black, ...black, ...white]), 2, 2, 2)]).toEqual([127])
    expect([...shownBrightness(Uint8Array.from([...white, ...black]), 2, 1, 1)]).toEqual([255, 0])
  })
})
