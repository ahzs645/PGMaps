import { describe, expect, it } from 'vitest'
import { finishSteps, inParts } from './steps'

describe('work a step at a time', () => {
  it('covers everything once, in order, with a step between parts and none for a job of one', () => {
    const parts = (count: number, size: number) => {
      const seen: [number, number][] = []
      const steps = [...inParts(count, size, (from, to) => seen.push([from, to]))].length
      return { seen, steps }
    }
    expect(parts(10, 4)).toEqual({
      seen: [
        [0, 4],
        [4, 8],
        [8, 10],
      ],
      steps: 2,
    })
    expect(parts(4, 4)).toEqual({ seen: [[0, 4]], steps: 0 })
    expect(parts(0, 4)).toEqual({ seen: [], steps: 0 })
  })

  it('runs through to what the steps made', () => {
    function* make() {
      let sum = 0
      yield* inParts(5, 2, (from, to) => {
        for (let i = from; i < to; i += 1) sum += i
      })
      return sum
    }
    expect(finishSteps(make())).toBe(10)
  })
})
