import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { deckWalk } from './deckWalk'
import { outdoorLevels, outdoorRuns, pathCeiling } from './outdoorVisibility'
import { createWalking } from './walking'

const read = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
const network = createWalking(read('./trails.json'), read('./campus-paths.json'), read('./approaches.json'))
const levels = outdoorLevels(network)
const runs = outdoorRuns(network, levels)
const { edges } = network.walks

describe('outdoor paths in a campus cutaway', () => {
  it('shows a branch with its entrance and keeps it on higher floors', () => {
    for (const [trail, floor] of [
      ['W17', 1],
      ['W23', 1],
      ['W24', 2],
      ['W25', 3],
      ['W26', 2],
      ['W27', 2],
      ['W28', 1],
      ['W29', 0],
      ['W30', 0],
      ['W31', 0],
      ['W32', 0],
      ['W33', 2],
      ['W34', 1],
      ['W35', 1],
      ['W36', 2],
      ['W37', 2],
      ['W38', 1],
    ] as const) {
      const branch = edges.filter((e) => e.sourceRoute === trail)
      expect(new Set(branch.map((e) => levels.get(e.id))), trail).toEqual(new Set([floor]))
      expect(new Set(runs.filter((r) => r.id === trail).map((r) => r.level)), trail).toEqual(new Set([floor]))
    }
    expect((['B', '1', '2', '3', '4', undefined, '14-1', '11-1'] as const).map(pathCeiling)).toEqual([
      0, 1, 2, 3, 4, 4, 4, 4,
    ])
  })
  it('keeps shared through paths on the basement and hides the final original spur only', () => {
    for (const id of ['e0001', 'e0034', 'e0049', 'e0234', 'e0289', 'e0308']) expect(levels.get(id), id).toBe(0)
    expect(levels.get('e0075')).toBe(1)
    expect(levels.get('e0235')).toBe(2)
  })
  it('agrees with each 3D segment and retains one matching tap target per drawn edge', () => {
    const { segments } = deckWalk(network)!
    for (const id of segments.keys()) expect(levels.get(id), id).toBe(2)
    expect(levels.size).toBe(edges.length)
    const drawn = outdoorRuns(network, levels, segments)
    for (const edge of edges) {
      if (segments.has(edge.id)) continue
      const a = network.point(edge.from)
      const b = network.point(edge.to)
      const lines = drawn.filter(
        (r) =>
          r.id === (edge.sourceRoute ?? edge.assumptionId) && r.coordinates.includes(a) && r.coordinates.includes(b),
      )
      expect(
        lines.map((r) => r.level),
        edge.id,
      ).toEqual([levels.get(edge.id)])
    }
  })
  it('leaves routes through hidden approaches available to directions', () => {
    const { anchor, walkBetween } = network
    const trip = walkBetween(anchor('W25'), anchor('P01'))!
    expect(trip.steps.some((s) => s.id === 'W25')).toBe(true)
    expect(runs.filter((r) => r.level <= pathCeiling('2')).some((r) => r.id === 'W25')).toBe(false)
    expect(walkBetween(anchor('W25'), anchor('P01'))?.drawn).toEqual(trip.drawn)
  })
})
