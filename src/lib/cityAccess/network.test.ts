import { describe, expect, it } from 'vitest'
import { addArcs, groupArcs, improveTimes, removeArcs, timesFrom, type Arc, type Overlay } from './network'

// 0 — 1 — 2 — 3 in a row, ten apart, and 4 on its own.
const row: Arc[] = [0, 1, 2].flatMap((i): Arc[] => [
  [i, i + 1, 10],
  [i + 1, i, 10],
])
const graph = groupArcs(5, row)

describe('timesFrom', () => {
  it('takes the nearest seed and leaves the unreachable at infinity', () => {
    expect([
      ...timesFrom(graph, [
        [0, 0],
        [3, 5],
      ]),
    ]).toEqual([0, 10, 15, 5, Infinity])
  })
  it('stops at the limit', () => {
    expect([...timesFrom(graph, [[0, 0]], 15)]).toEqual([0, 10, Infinity, Infinity, Infinity])
  })
  it('goes only the way an arc points', () => {
    expect([...timesFrom(groupArcs(2, [[0, 1, 1]]), [[1, 0]])]).toEqual([Infinity, 0])
  })
})

describe('improveTimes', () => {
  it('matches a fresh search and says what changed, so a trial can be undone', () => {
    const link: Arc[] = [
      [0, 3, 4],
      [3, 0, 4],
      [3, 4, 1],
    ]
    const overlay: Overlay = new Map()
    const times = timesFrom(graph, [[0, 0]])
    const before = [...times]
    addArcs(overlay, link)
    const changed = improveTimes(graph, overlay, times, link)
    expect([...times]).toEqual([...timesFrom(groupArcs(5, [...row, ...link]), [[0, 0]])])
    expect(new Set(changed.keys())).toEqual(new Set([2, 3, 4]))
    for (const [node, time] of changed) times[node] = time
    removeArcs(overlay, link)
    expect([...times]).toEqual(before)
    expect(overlay.size).toBe(0)
  })
})
