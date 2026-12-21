import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Floor } from './campus'
import ground from './campus-ground.json'
import entrances from './entrances.json'
import { entranceCandidates } from './entrances'
import { indoorPaths } from './indoorPaths'
import { lowerHalls, onCampus } from './lowerFloors'
import { storeyElevation } from './mapFloors'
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
        expect(paths.get('B')).toContainEqual({ storey: 'B', points: [[...onCampus(hall, [x, z]), 0.1]] })
      }
  })

  it('stops every measured entrance approach at its outside sill at the door elevation', () => {
    for (const { room, floor, x, z, height, via, sill } of entranceCandidates(network)) {
      if (!via || !sill) {
        expect(room).toBe('07-211')
        continue
      }
      const storey = floor as Floor
      const rise = ground.floor1 + height + 0.1 - storeyElevation(storey)
      const points = [[x, z], ...via.slice(0, sill)].map(([a, b]) => [a, b, rise])
      expect(paths.get(storey), room).toContainEqual({ storey, points })
    }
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
