import { expect, it } from 'vitest'
import { glanceOf, likeness } from './glance'

/** Sky over a wall that is `red` on its left part. */
function picture(width: number, height: number, split: number, light = 1) {
  const data = new Uint8ClampedArray(4 * width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const colour = y < height / 3 ? [120, 160, 230] : x < width * split ? [180, 60, 50] : [150, 150, 140]
      data.set([...colour.map((v) => v * light), 255], 4 * (y * width + x))
    }
  return { data, width, height }
}

it('finds the same view at another size and on a darker day before another view', () => {
  const asked = glanceOf(picture(320, 240, 0.3))
  const same = likeness(asked, glanceOf(picture(400, 300, 0.3, 0.6)))
  const other = likeness(asked, glanceOf(picture(320, 240, 0.8)))
  expect(likeness(asked, asked)).toBeCloseTo(1)
  expect(same).toBeGreaterThan(0.95)
  expect(other).toBeLessThan(same - 0.1)
})

it('has a number for a picture of one colour', () => {
  const plain = glanceOf({ data: new Uint8ClampedArray(4 * 64 * 64), width: 64, height: 64 })
  expect(Number.isFinite(likeness(plain, plain))).toBe(true)
})
