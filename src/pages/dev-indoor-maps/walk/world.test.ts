import { describe, expect, it } from 'vitest'
import { squares } from './world'

describe('the bare ground of an engine', () => {
  const side = 1537
  const middle = (side - 1) / 2
  const marked = (...posts: [east: number, north: number][]) => {
    const all = new Uint8Array(side * side)
    for (const [east, north] of posts) all[(north + middle) * side + east + middle] = 1
    return all
  }
  it('has one square for posts that make one', () => {
    const block = [0, 1, 2].flatMap((east) => [4, 5].map((north): [number, number] => [east, north]))
    expect([...squares(marked(...block), side)]).toEqual([-0.5, 3.5, 2.5, 5.5])
  })
  it('parts what is not in one square, and has every post once', () => {
    const list = squares(marked([0, 0], [1, 0], [0, 1], [5, 1]), side)
    expect([...list]).toEqual([-0.5, -0.5, 1.5, 0.5, -0.5, 0.5, 0.5, 1.5, 4.5, 0.5, 5.5, 1.5])
  })
  it('has none where nothing is laid', () => {
    expect(squares(marked(), side)).toHaveLength(0)
  })
})
