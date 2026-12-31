import { describe, expect, it } from 'vitest'

import { bestOutlineGaps, gapsLine, outlineGaps, readOutlines, topOfDepth, type LinePoint } from './outlineGaps'

const frame = { height: 300, focalPx: 400 }
const line = (y: (x: number) => number | null, step = 4): Array<LinePoint | null> =>
  Array.from({ length: 101 }, (_, i) => {
    const at = y(i * step)
    return at === null ? null : { x: i * step, y: at }
  })
const flat = line(() => 150)

describe('where an outline is off', () => {
  it('agrees with itself', () => {
    const gaps = outlineGaps(flat, flat, frame)!
    expect(gaps.share).toEqual({ agrees: expect.closeTo(1), close: 0, off: 0 })
    expect(gaps.stretches).toHaveLength(1)
    expect(gaps.worst).toBeNull()
  })

  it('grades each stretch and measures it, above as positive', () => {
    // 7 px at 400 px of focal length is 1.0°, 21 px is 3.0°.
    const photo = line((x) => (x < 100 ? 150 : x < 200 ? 143 : 171))
    const { stretches, worst } = outlineGaps(photo, flat, frame)!
    expect(stretches.map((s) => s.grade)).toEqual(['agrees', 'close', 'off'])
    expect(stretches[1].degrees).toBeCloseTo(1, 1)
    expect(stretches[2].degrees).toBeCloseTo(-3, 1)
    expect(worst).toBe(stretches[2])
    // Drawn without holes: each stretch starts where the one before ends.
    expect(stretches[1].points[0]).toEqual(stretches[0].points.at(-1))
  })

  it('does not call one odd column a stretch', () => {
    const photo = line((x) => (x === 200 ? 60 : 150))
    expect(outlineGaps(photo, flat, frame)!.stretches.map((s) => s.grade)).toEqual(['agrees'])
  })

  it('breaks where either line has nothing, and says nothing from a few columns', () => {
    const gap = line((x) => (x > 150 && x < 250 ? null : 150))
    expect(outlineGaps(gap, flat, frame)!.stretches).toHaveLength(2)
    expect(outlineGaps(flat, gap, frame)!.stretches).toHaveLength(2)
    expect(
      outlineGaps(
        line((x) => (x < 20 ? 150 : null)),
        flat,
        frame,
      ),
    ).toBeNull()
    expect(outlineGaps(flat, [], frame)).toBeNull()
  })

  it('takes the reading that agrees best', () => {
    const wrong = line(() => 40)
    expect(bestOutlineGaps([wrong, flat], flat, frame)!.share.agrees).toBeCloseTo(1)
    expect(bestOutlineGaps([], flat, frame)).toBeNull()
  })

  it('says it in words, in the photo’s own pixels', () => {
    const photo = line((x) => (x < 200 ? 150 : 171))
    const gaps = outlineGaps(photo, flat, frame)!
    expect(gapsLine(gaps, 10)).toBe('50% agrees, 0% close, 50% off. Largest gap 3.0° (210 px).')
  })

  it('finds the top of what a depth picture covers', () => {
    // Four columns: nothing, all the way up, covered from the second row, covered at the bottom.
    const depth = new Float32Array([0, 5, 0, 0, 0, 5, 7, 0, 0, 5, 7, 9])
    expect(topOfDepth(depth, 4, 3)).toEqual([null, null, { x: 2.5, y: 1 }, { x: 3.5, y: 2 }])
  })

  it('reads a clean roofline in a picture', () => {
    const width = 240,
      height = 160
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        data.set(y < (x < 120 ? 60 : 90) ? [150, 190, 235, 255] : [70, 65, 60, 255], (y * width + x) * 4)
    const lines = readOutlines({ data, width, height })
    expect(lines.length).toBeGreaterThan(0)
    const roof = line((x) => (x < 120 ? 60 : 90)).filter((p) => p && p.x < width)
    expect(bestOutlineGaps(lines, roof, { height, focalPx: 200 })!.share.agrees).toBeGreaterThan(0.85)
  })
})
