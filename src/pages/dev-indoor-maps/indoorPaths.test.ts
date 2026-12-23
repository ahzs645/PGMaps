import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Floor } from './campus'
import ground from './campus-ground.json'
import entrances from './entrances.json'
import { entranceCandidates } from './entrances'
import { indoorPaths, pathsByType, visiblePaths } from './indoorPaths'
import { lowerHalls, onCampus } from './lowerFloors'
import { storeyElevation } from './mapFloors'
import { pathTypes } from './presentation'
import { createWalking } from './walking'

const load = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
const network = createWalking(load('./trails.json'), load('./campus-paths.json'), load('./approaches.json'))
const bytes = readFileSync(new URL('./indoor-paths.bin', import.meta.url))
const manifest = { schemaVersion: 1 as const, id: 'unbc', revision: entrances.graph, outline: entrances.outline }
const paths = indoorPaths(bytes, manifest, network)

describe('Developer indoor paths', () => {
  it('draws the visible storey, including separate landings for changes of floor', () => {
    expect([...paths.keys()].sort()).toEqual(['1', '11-1', '11-2', '14-1', '14-2', '14-3', '2', '3', '4', 'B'])
    for (const [floor, lines] of paths) {
      expect(lines.every((l) => l.storey === floor && l.points.flat().every(Number.isFinite))).toBe(true)
      expect(
        lines.some((l) => l.points.length > 1),
        floor,
      ).toBe(true)
      expect(
        lines.some((l) => l.points.length === 1),
        floor,
      ).toBe(true)
    }
    for (const hall of lowerHalls)
      for (const { foot } of hall.transfers) {
        const [x, z] = hall.nodes[foot]
        expect(paths.get('B')).toContainEqual({ storey: 'B', kind: 'main', points: [[...onCampus(hall, [x, z]), 0.1]] })
      }
  })

  it('stops every measured entrance approach at its outside sill at the door elevation', () => {
    const candidates = entranceCandidates(network)
    expect(candidates).toHaveLength(27)
    expect(candidates.some(({ room }) => room === '07-211')).toBe(false)
    for (const { room, floor, x, z, height, via, sill } of candidates) {
      if (!via || !sill) throw new Error('Missing exterior sill at ' + room)
      const storey = floor as Floor
      const rise = ground.floor1 + height + 0.1 - storeyElevation(storey)
      const points = [[x, z], ...via.slice(0, sill)].map(([a, b]) => [a, b, rise])
      expect(paths.get(storey), room).toContainEqual({ storey, points, kind: 'entrances' })
    }
  })

  it('follows the upper entry down both flights to the hall at the same elevation on Floor 1', () => {
    const entrances = visiblePaths(paths, 'entrances', false)
    const from = (floor: Floor, x: number, z: number) =>
      entrances.get(floor)!.filter(({ points }) => points[0][0] === x && points[0][1] === z)
    const upper = from('2', -18.598, 72.255)
    expect(upper).toHaveLength(2)
    const stairs = upper.find(({ points }) => points.at(-1)![0] === -8.085)!.points
    const hall = from('1', -8.085, 67.696)[0].points
    const levels = [...new Set(stairs.map((p) => p[2]))]
    expect(levels).toHaveLength(3)
    expect(levels[0] - levels[1]).toBeCloseTo(1.4)
    expect(levels[1] - levels[2]).toBeCloseTo(3)
    expect(levels[2] + storeyElevation('2')).toBeCloseTo(hall[0][2] + storeyElevation('1'))
    expect(hall.at(-1)![0]).toBeCloseTo(-1.311)
  })

  it('isolates entrances, room approaches and main paths without changing the cached drawing', () => {
    const main = visiblePaths(paths, 'main', true)
    const doors = visiblePaths(paths, 'doors', true)
    const entrances = visiblePaths(paths, 'entrances', true)
    for (const [floor, lines] of paths) {
      const groups = [main, doors, entrances].flatMap((group) => group.get(floor)!)
      expect(new Set(groups)).toEqual(new Set(lines))
      expect(groups).toHaveLength(lines.length)
      expect(doors.get(floor)!.every((l) => l.kind === 'doors' && l.points.length > 1)).toBe(true)
      expect(entrances.get(floor)!.every((l) => l.kind === 'entrances' && l.points.length > 1)).toBe(true)
      expect(main.get(floor)!.some((l) => l.points.length === 1)).toBe(true)
    }
    expect(entrances.get('B')).toHaveLength(1)
    expect(entrances.get('B')![0].points.at(-1)?.slice(0, 2)).toEqual([49.814, -162.083])
    expect(doors.get('B')!.length).toBeGreaterThan(0)
    for (const floor of ['11-1', '14-2'] as const) expect(entrances.get(floor)).toHaveLength(1)
    expect(entrances.get('1')!.some(({ points }) => points.at(-1)?.[0] === 83.972)).toBe(true)
    expect(doors.get('1')!.some(({ points }) => points.some(([x, z]) => x === 84.434 && z === -82.922))).toBe(true)
    expect(visiblePaths(paths, 'all', true)).toBe(paths)
  })

  it('marks every line with its own type to colour them all at once', () => {
    const coloured = pathsByType(paths)
    const kinds = pathTypes.map(({ kind }) => kind)
    for (const [floor, lines] of paths) {
      expect(coloured.get(floor)!.map(({ points }) => points)).toEqual(lines.map(({ points }) => points))
      expect(coloured.get(floor)!.every(({ kind, tone }) => tone === kind && kinds.includes(kind))).toBe(true)
    }
    expect(new Set([...coloured.values()].flat().map(({ tone }) => tone))).toEqual(new Set(kinds))
    for (const theme of [0, 1]) expect(new Set(pathTypes.map(({ colour }) => colour[theme])).size).toBe(4)
  })

  it('retains the Agora door stops when alternate paths are hidden', () => {
    const simple = visiblePaths(paths, 'all', false).get('1')!
    const at = (x: number, z: number) => simple.some(({ points }) => points.some(([a, b]) => a === x && b === z))
    expect(at(3.993, 12.935)).toBe(true)
    expect(at(2.815, 15.407)).toBe(true)
    for (const [x, z] of [
      [3.464, -8.391],
      [5.427, 14.647],
    ]) {
      expect(at(x, z)).toBe(false)
      expect(paths.get('1')!.some(({ points }) => points.some(([a, b]) => a === x && b === z))).toBe(true)
    }
  })

  it('branches from the east lobby walk for W11 and leaves the theatre doors on their own spur', () => {
    const simple = visiblePaths(paths, 'all', false).get('1')!
    const entry = simple.find(({ kind, points }) => kind === 'entrances' && points.at(-1)?.[0] === 38.745)!
    const branch = entry.points.at(-2)!
    const lobby = simple.find(
      ({ kind, points }) => kind === 'main' && points[0][0] === 38.422 && points[1][0] === 35.753,
    )!
    const [[a, b], [c, d]] = lobby.points
    const fraction = (branch[0] - a) / (c - a)
    expect(fraction).toBeGreaterThan(0)
    expect(fraction).toBeLessThan(1)
    expect(Math.abs(b + fraction * (d - b) - branch[1])).toBeLessThan(0.001)
    const innerDoor = simple.find(({ kind, points }) => kind === 'doors' && points.some(([x]) => x === 34.072))!
    for (const point of innerDoor.points) expect(entry.points).not.toContainEqual(point)
  })

  it('crosses the 04-245 door and keeps the unconfirmed rear terrace outside the network', () => {
    const lines = paths.get('2')!
    expect(lines.map((l) => l.points.map(([x, z]) => [x, z]))).toContainEqual([
      [-11.99, 31.102],
      [-11.633, 32.33],
    ])
    for (const { points } of lines)
      for (let i = 1; i < points.length; i++) {
        const [x, z] = points[i - 1]
        const dx = points[i][0] - x,
          dz = points[i][1] - z
        const t = Math.max(0, Math.min(1, (-dx * (x + 25.75) - dz * (z + 1.44)) / (dx * dx + dz * dz || 1)))
        expect(Math.hypot(x + t * dx + 25.75, z + t * dz + 1.44)).toBeGreaterThan(0.5)
      }
  })

  it('rejects a different routing graph or campus alignment', () => {
    for (const change of [{ revision: 'other' }, { outline: 'other' }])
      expect(() => indoorPaths(bytes, { ...manifest, ...change }, network)).toThrow(/do not match/)
  })
})
