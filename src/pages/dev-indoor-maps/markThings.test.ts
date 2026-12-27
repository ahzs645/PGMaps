import { expect, it } from 'vitest'
import raw from './campus-marks.json'
import { readMarks } from './campusMarks'
import { isMailbox, MAILBOX_HEIGHT } from './mailboxPieces'
import { markThings } from './markThings'

it('stands every mailbox on the ground at its mark, its front the way it faces', () => {
  const boxes = readMarks(raw).filter(isMailbox)
  expect(boxes.map(({ id }) => id)).toEqual(['mailbox-neyoh'])
  const points: [number, number, number][] = []
  const [thing] = markThings([{ ...boxes[0], faces: 90 }], 'simple')
  thing.draw(
    (at, ground) => {
      expect(at).toEqual(boxes[0].at)
      return (x, y, up) => points.push([x, y, ground + up])
    },
    [700],
    0,
  )
  const range = (axis: number) => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))]
  expect(range(2)[0]).toBeCloseTo(700)
  expect(range(2)[1]).toBeCloseTo(700 + MAILBOX_HEIGHT)
  const behind = points.filter(([x]) => x < -0.2).map(([, , up]) => up)
  expect(Math.max(...behind)).toBeCloseTo(701.261)
  // The plates and the label are a little in front of the box.
  expect(range(0)[1]).toBeCloseTo(0.281)
  expect(range(0)[0]).toBeCloseTo(-0.271)
})
