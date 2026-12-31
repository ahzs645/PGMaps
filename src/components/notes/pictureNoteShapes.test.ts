import { describe, expect, it } from 'vitest'
import { pictureAnchor, pictureArrow, thinned, type PicturePoint } from './pictureNoteShapes'

describe('notes on a picture', () => {
  it('has the words of a line off the tip of its arrow, and of an area in its middle', () => {
    expect(pictureAnchor({ kind: 'line', points: [[0.1, 0.2], [0.5, 0.6]] })).toEqual([0.1, 0.2]) // prettier-ignore
    expect(pictureAnchor({ kind: 'pin', points: [[0.3, 0.4]] })).toEqual([0.3, 0.4])
    const [x, y] = pictureAnchor({ kind: 'area', points: [[0, 0], [0.6, 0], [0.6, 0.3]] }) // prettier-ignore
    expect(x).toBeCloseTo(0.4)
    expect(y).toBeCloseTo(0.1)
  })

  it('draws both barbs of an arrow as long, on a picture twice as wide as it is high', () => {
    const shape = 2
    const [a, tip, b] = pictureArrow([[0.1, 0.1], [0.5, 0.7]], shape)! // prettier-ignore
    const far = ([x, y]: PicturePoint) => Math.hypot(x - tip[0], (y - tip[1]) / shape)
    expect(tip).toEqual([0.5, 0.7])
    expect(far(a)).toBeCloseTo(far(b))
    expect(pictureArrow([[0.5, 0.5], [0.5, 0.5]], shape)).toBeUndefined() // prettier-ignore
  })

  it('leaves out the points of a stroke that do not change it', () => {
    const straight = Array.from({ length: 50 }, (_, i): PicturePoint => [0.1 + i * 0.01, 0.2])
    const found = thinned([...straight, [0.59, 0.8]], 1.5, 0.002)
    expect(found).toHaveLength(3)
    expect(found.at(-1)![1]).toBeCloseTo(0.8)
  })
})
