import { describe, expect, it } from 'vitest'
import { neighbours, type Edge, type Spot, welded } from './indoorFaces'

const ring = (...places: [number, number][]) =>
  places.map(([x, z], i): Edge => {
    const [u, w] = places[(i + 1) % places.length]
    return [[x, 0, z] as Spot, [u, 0, w] as Spot]
  })
const closed = (edges: readonly Edge[]) => edges.every((edge) => neighbours(edges)(edge).every(Boolean))

describe('a wall that two drawings draw a little apart', () => {
  it('meets in the middle of a step of a centimetre, with no slit', () => {
    const walls = welded(ring([0, 0], [2, 0], [2, 0.01], [4, 0.01], [4, 0.2], [0, 0.2]))
    expect(walls).toHaveLength(5)
    expect(walls[0][1]).toEqual([2, 0, 0.005])
    expect(walls[1][0]).toEqual([2, 0, 0.005])
    expect(closed(walls)).toBe(true)
  })
  it('keeps a step that is deep enough to be one', () => {
    const walls = ring([0, 0], [2, 0], [2, 0.05], [4, 0.05], [4, 0.2], [0, 0.2])
    expect(welded(walls)).toEqual(walls)
  })
  it('keeps a post with many short sides round and closed', () => {
    const sides = 24
    const post = ring(
      ...Array.from({ length: sides }, (_, i): [number, number] => {
        const turn = (2 * Math.PI * i) / sides
        return [0.07 * Math.cos(turn), 0.07 * Math.sin(turn)]
      }),
    )
    const walls = welded(post)
    expect(walls).toHaveLength(sides / 2)
    expect(closed(walls)).toBe(true)
  })
  it('leaves an end where it stands on the face of another wall', () => {
    const [step, wall]: Edge[] = [
      [
        [2, 0, 0],
        [2, 0, 0.01],
      ],
      [
        [2, 0, 0.01],
        [4, 0, 0.01],
      ],
    ]
    expect(welded([step, wall])).toEqual([[step[0], wall[1]]])
  })
})
