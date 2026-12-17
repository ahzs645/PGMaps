import { describe, expect, it } from 'vitest'
import {
  clearFirst,
  clusterByPixels,
  fittingText,
  GRADE_LABEL_ABOVE_PX,
  GRADE_LABEL_BELOW_PX,
  gradeLabelSpots,
  GROUND_GRADE_MAX_PIECES,
  groundGradeBreaks,
  groundGradePieceCount,
  junctionDifferenceShown,
  junctionLabelNames,
  lineBoxes,
  lineLevelAt,
  placeLabels,
  rotatedTextBox,
  textBox,
} from './profileLabelLayout'

const stations = (length: number, ground: (chainage: number) => number | null, step = 10) =>
  Array.from({ length: Math.floor(length / step) + 1 }, (_, i) => ({
    chainage: i * step,
    groundElevation: ground(i * step),
  }))

describe('ground-grade pieces', () => {
  it('scale with the plot width and the zoom, within the cap', () => {
    expect(groundGradePieceCount(3000, 3000, 330)).toBe(3)
    expect(groundGradePieceCount(3000, 3000, 1100)).toBe(10)
    // Zoomed to a tenth of the road, the whole road holds ten times the pieces.
    expect(groundGradePieceCount(3000, 300, 330)).toBe(30)
    expect(groundGradePieceCount(30000, 300, 1100)).toBe(GROUND_GRADE_MAX_PIECES)
    expect(groundGradePieceCount(0, 0, 0)).toBe(1)
  })

  it('keep straight ground as one piece rather than cutting it into equal lengths', () => {
    expect(
      groundGradeBreaks(
        stations(1000, (c) => 900 + c * 0.03),
        1000,
        8,
        50,
      ),
    ).toEqual([0, 1000])
  })

  it('break where the ground bends, the largest bend first', () => {
    // Down 5 % to 400 m, then up 3 %: one bend, at the valley floor.
    const valley = stations(1000, (c) => (c <= 400 ? 900 - c * 0.05 : 880 + (c - 400) * 0.03))
    expect(groundGradeBreaks(valley, 1000, 8, 50)).toEqual([0, 400, 1000])
    expect(groundGradeBreaks(valley, 1000, 1, 50)).toEqual([0, 1000])
  })

  it('never make a piece shorter than the minimum', () => {
    const bumpy = stations(1000, (c) => 900 + 3 * Math.sin(c / 15))
    const cuts = groundGradeBreaks(bumpy, 1000, 40, 80)
    expect(cuts.length - 1).toBeLessThanOrEqual(40)
    for (let i = 1; i < cuts.length; i++) expect(cuts[i] - cuts[i - 1]).toBeGreaterThanOrEqual(80 - 1e-9)
  })

  it('read the road end a hair past its last stored station', () => {
    const valley = stations(1000, (c) => (c <= 400 ? 900 - c * 0.05 : 880 + (c - 400) * 0.03))
    expect(groundGradeBreaks(valley, 1000 + 2e-7, 8, 50)).toEqual([0, 400, 1000 + 2e-7])
  })

  it('split a terrain gap away from known ground', () => {
    const gapped = stations(1000, (c) => (c > 300 && c < 500 ? null : 900 + c * 0.02))
    const cuts = groundGradeBreaks(gapped, 1000, 8, 50)
    expect(cuts).toContain(300)
    expect(cuts).toContain(500)
  })
})

describe('placing labels', () => {
  const bounds = { left: 0, top: 0, right: 200, bottom: 100 }

  it('places the higher priority first and moves a lower one to its next option', () => {
    const box = textBox(50, 50, 'abcdef', 9)
    const placed = placeLabels(
      [
        {
          id: 'low',
          priority: 1,
          options: [
            { box, value: 'low-right' },
            { box: textBox(45, 50, 'abcdef', 9, 'end'), value: 'low-left' },
          ],
        },
        { id: 'high', priority: 2, options: [{ box, value: 'high' }] },
      ],
      { bounds },
    )
    expect(placed.get('high')).toBe('high')
    expect(placed.get('low')).toBe('low-left')
  })

  it('leaves out a label with no free option, or one outside the plot', () => {
    const box = textBox(50, 50, 'abcdef', 9)
    const placed = placeLabels(
      [
        { id: 'a', priority: 2, options: [{ box, value: 1 }] },
        { id: 'b', priority: 1, options: [{ box, value: 2 }] },
        { id: 'edge', priority: 3, options: [{ box: textBox(195, 50, 'abcdef', 9), value: 3 }] },
      ],
      { bounds },
    )
    expect([...placed.keys()]).toEqual(['a'])
  })

  it('keeps clear of obstacles', () => {
    const box = textBox(50, 50, 'abc', 9)
    expect(
      placeLabels([{ id: 'a', priority: 1, options: [{ box, value: 1 }] }], { bounds, obstacles: [box] }).size,
    ).toBe(0)
  })

  it('boxes rotated text by its rotated extent', () => {
    const flat = rotatedTextBox(100, 50, 'abcdefghij', 9, 0),
      steep = rotatedTextBox(100, 50, 'abcdefghij', 9, 60)
    expect(steep.bottom - steep.top).toBeGreaterThan(flat.bottom - flat.top)
    expect(steep.right - steep.left).toBeLessThan(flat.right - flat.left)
  })
})

describe('grade labels along their line', () => {
  it('stand the same distance off the line however steep it is drawn', () => {
    for (const angle of [0, 35, -57, 80]) {
      const a = (angle * Math.PI) / 180
      // Signed distance from the line through (100, 50) at this angle; negative is above it on screen.
      const off = gradeLabelSpots(100, 50, angle).map((p) => (p.y - 50) * Math.cos(a) - (p.x - 100) * Math.sin(a))
      expect(off[0]).toBeCloseTo(-GRADE_LABEL_ABOVE_PX, 9)
      expect(off[1]).toBeCloseTo(GRADE_LABEL_BELOW_PX, 9)
    }
  })

  it('read the level of the line between stations, and none in a gap or off its ends', () => {
    const line = [0, 10, 20, 30, 40].map((x) => ({ x, design: x === 30 ? null : x / 10 }))
    expect(lineLevelAt(line, 'design', 14)).toBeCloseTo(1.4, 9)
    expect(lineLevelAt(line, 'design', 20)).toBe(2)
    expect(lineLevelAt(line, 'design', 40)).toBe(4)
    expect(lineLevelAt(line, 'design', 25)).toBeNull()
    expect(lineLevelAt(line, 'design', 41)).toBeNull()
    expect(lineLevelAt([], 'design', 0)).toBeNull()
  })
})

describe('a callout with little room', () => {
  it('drops to its shorter text, then to none', () => {
    const texts = ['0+343.1 · 712.28', '0+343.1']
    expect(fittingText(texts, 8.5, 200)).toBe(texts[0])
    expect(fittingText(texts, 8.5, 50)).toBe(texts[1])
    expect(fittingText(texts, 8.5, 20)).toBeNull()
  })
})

describe('a drawn line as boxes', () => {
  it('covers the line between two pixels and nothing across a gap', () => {
    const boxes = lineBoxes((px) => (px > 11 && px < 13 ? null : px * 2), 0, 24, 6)
    expect(boxes.map((b) => [b.left, b.right])).toEqual([
      [0, 6],
      [18, 24],
    ])
    expect(boxes[0]).toMatchObject({ top: -1.5, bottom: 13.5 })
  })

  it('prefers the options clear of a box and refuses none', () => {
    const at = (x: number) => ({ box: textBox(x, 50, 'abc', 9) })
    const [hit, clear, alsoHit] = [at(50), at(120), at(52)]
    expect(clearFirst([hit, clear, alsoHit], [hit.box])).toEqual([clear, hit, alsoHit])
  })

  it('moves only the label told to avoid it', () => {
    const bounds = { left: 0, top: 0, right: 200, bottom: 100 }
    const box = textBox(50, 50, 'abc', 9),
      clear = textBox(50, 90, 'abc', 9)
    const options = [
      { box, value: 'on it' },
      { box: clear, value: 'clear' },
    ]
    expect(placeLabels([{ id: 'a', priority: 1, options, avoid: [box] }], { bounds }).get('a')).toBe('clear')
    expect(placeLabels([{ id: 'a', priority: 1, options }], { bounds }).get('a')).toBe('on it')
  })
})

describe('crossing ticks', () => {
  it('group items within the pixel distance of the group start', () => {
    const groups = clusterByPixels([0, 2, 5, 7, 30, 31], (x) => x, 6)
    expect(groups).toEqual([[0, 2, 5], [7], [30, 31]])
  })
})

describe('junction labels', () => {
  it('drop "as mapped" and fall back to the last name part', () => {
    expect(junctionLabelNames('R01860 · B4 · as mapped')).toEqual(['R01860 · B4', 'B4'])
    expect(junctionLabelNames('Spur 2')).toEqual(['Spur 2'])
  })

  it('print a level difference only when it is worth reading', () => {
    expect(junctionDifferenceShown(0)).toBe(false)
    expect(junctionDifferenceShown(-0.01)).toBe(false)
    expect(junctionDifferenceShown(0.05)).toBe(true)
    expect(junctionDifferenceShown(null)).toBe(false)
  })
})
