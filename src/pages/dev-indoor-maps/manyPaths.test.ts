import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { CampusPaths } from './campusPaths'
import type { ApproachPacket } from './entrances'
import {
  describeMany,
  heldOf,
  MIXED,
  pathsAt,
  pathsIn,
  removeMany,
  sharedFields,
  stretchAt,
  togglePath,
  touches,
} from './manyPaths'
import {
  allPaths,
  changePaths,
  current,
  describePath,
  heldPlaces,
  pathHeld,
  pathLinesNow,
  placeOf,
  startPaths,
  undoPaths,
  type PathDesk,
} from './pathDraft'
import { emptyEdits } from './pathEdits'
import { createWalking, type TrailPacket, type XY } from './walking'

const load = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
const packet: TrailPacket = load('./trails.json')
const approaches: ApproachPacket = load('./approaches.json')
const walks = createWalking(packet, load('./campus-paths.json') as CampusPaths, approaches).reviewed
const start: PathDesk = { walks, held: heldPlaces(walks, approaches), edits: emptyEdits(packet.sourceSha256) }
const all = allPaths(start)
const open = all.filter((id) => !pathHeld(start, id))
const held = all.find((id) => pathHeld(start, id))!
const [a, b, c] = open
const at = (id: string): XY[] => pathLinesNow(start, id)[0].map((node) => placeOf(start, node)!)
const box = ([x, y]: XY, r: number): XY[] => [
  [x - r, y - r],
  [x + r, y - r],
  [x + r, y + r],
  [x - r, y + r],
]

describe('several paths', () => {
  it('are chosen and let go one at a time', () => {
    expect(togglePath([a], b)).toEqual([a, b])
    expect(togglePath([a, b], a)).toEqual([b])
  })
  it('say what they have in common', () => {
    const edits = describePath({ ...start, edits: describePath(start, a, { kind: 'road', closed: true }) }, b, {
      kind: 'road',
    })
    expect(sharedFields({ ...start, edits }, [a, b])).toEqual({ kind: 'road', closed: MIXED, note: undefined })
    expect(sharedFields({ ...start, edits }, [a])).toEqual({ kind: 'road', closed: true, note: undefined })
  })
  it('change together as one step, and those that must stay open do', () => {
    const history = startPaths(start.edits)
    const edits = describeMany(start, [a, held, b], { closed: true })
    expect([a, held, b].map((id) => !!edits.paths[id]?.closed)).toEqual([true, false, true])
    const next = changePaths(history, edits)
    expect(undoPaths(next).now).toEqual(start.edits)
    // Clearing the field leaves nothing behind.
    expect(describeMany({ ...start, edits }, [a, b], { closed: undefined }).paths).toEqual({})
    expect(describeMany(start, [held], { closed: true })).toBe(start.edits)
  })
  it('are taken out together, but for those that are needed', () => {
    const edits = removeMany(start, [a, held, c])
    expect([a, held, c].map((id) => edits.paths[id])).toEqual([null, undefined, null])
    expect(heldOf(start, [a, held, c])).toEqual([held])
  })
})

describe('choosing on the map', () => {
  it('finds stretches in a box that only pass through it', () => {
    const ring = box([0, 0], 1)
    expect(
      touches(
        [
          [-5, 0],
          [5, 0.2],
        ],
        ring,
      ),
    ).toBe(true)
    expect(
      touches(
        [
          [0.5, 0.5],
          [0.6, 0.6],
        ],
        ring,
      ),
    ).toBe(true)
    expect(
      touches(
        [
          [-5, 3],
          [5, 3],
        ],
        ring,
      ),
    ).toBe(false)
  })
  it('takes the paths in a box on the campus', () => {
    const [first, second] = at(a)
    const middle: XY = [(first[0] + second[0]) / 2, (first[1] + second[1]) / 2]
    expect(pathsIn(start, box(middle, 1e-6))).toContain(a)
    expect(pathsIn(start, box([0, 0], 1))).toEqual([])
    expect(pathsIn(start, box(middle, 1))).toHaveLength(all.length)
  })
  it('offers every path where several meet, and one alone away from there', () => {
    const { nodes, edges } = current(start)
    const meeting = (node: string) =>
      new Set(edges.filter((e) => e.sourceRoute && (e.from === node || e.to === node)).map((e) => e.sourceRoute!))
    const node = Object.keys(nodes).find((n) => meeting(n).size > 2)!
    const found = pathsAt(start, nodes[node].coordinate, 5, 1)
    expect(found.length).toBeGreaterThan(2)
    for (const id of meeting(node)) expect(found).toContain(id)
    expect(pathsAt(start, [0, 0], 5, 1)).toEqual([])
  })
  it('names the stretch under a tap', () => {
    const edge = current(start).edges.find((e) => e.sourceRoute === a)!
    const [p, q] = [placeOf(start, edge.from)!, placeOf(start, edge.to)!]
    expect(stretchAt(start, a, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2])).toBe(edge.id)
    expect(stretchAt(start, 'none', p)).toBeUndefined()
  })
})
