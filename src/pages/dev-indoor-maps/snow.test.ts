import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { CampusPaths } from './campusPaths'
import type { ApproachPacket } from './entrances'
import {
  addBend,
  addPath,
  allPaths,
  current,
  extendPath,
  heldPlaces,
  joinPoint,
  ontoPaths,
  pathHeld,
  pathLinesNow,
  pathProblems,
  placeOf,
  pointHeld,
  readPaths,
  removePath,
  removePoint,
  removeStretch,
  revertPath,
  type PathDesk,
} from './pathDraft'
import { emptyEdits, formatEdits, readEdits, type PathEdits, type SnowSection } from './pathEditsFile'
import { carriedOver, readRoads, sectionsOf, snowLines, spreadOf, wayAlong } from './snow'
import { differentSnow, revertSnow, setSnow, setSnowMany, snowOf, snowRoute, spanMetres, spanSnow } from './snowDraft'
import { createWalking, type TrailPacket, type XY } from './walking'

const text = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8')
const load = (file: string) => JSON.parse(text(file))
const packet: TrailPacket = load('./trails.json')
const paths: CampusPaths = load('./campus-paths.json')
const approaches: ApproachPacket = load('./approaches.json')
const shipped = readEdits(load('./path-edits.json'))!
const roads = readRoads(load('./unbc-roads.geojson'))
const walks = createWalking(packet, paths, approaches).reviewed
const start: PathDesk = { walks, held: heldPlaces(walks, approaches), edits: emptyEdits(packet.sourceSha256), roads }
const on = (edits: PathEdits, desk = start): PathDesk => ({ ...desk, edits })
const nameOf = (id: string) => 'Path ' + id
const route = (desk: PathDesk, id: string) => snowRoute(desk, id, nameOf)!
const metre = 1 / walks.projection.y_m_per_degree

/** A new path of its own beside the campus, with a point every 20 m. */
function made(count = 6) {
  const [lng, lat] = walks.nodes[walks.anchors.P01].coordinate
  const spots = Array.from({ length: count }, (_, i) => ({ at: [lng - 0.0004, lat + (30 + i * 20) * metre] as XY }))
  const { edits, id } = addPath(start, spots, 'Test walk')
  const desk = on(edits)
  return { desk, id: id!, nodes: pathLinesNow(desk, id!)[0] }
}
const sectioned = () => {
  const { desk, id, nodes } = made()
  return { id, nodes, desk: on(setSnow(desk, route(desk, id), 2, { from: nodes[1], to: nodes[3] })) }
}

describe('sections of a route', () => {
  const line = ['a', 'b', 'c', 'd', 'e']
  it('are read as one priority for each stretch, and the lower number holds where two meet', () => {
    const sections: SnowSection[] = [
      { priority: 3, from: 'a', to: 'd' },
      { priority: 1, from: 'e', to: 'c' },
    ]
    expect(spreadOf([line], sections)).toEqual([[3, 3, 1, 1]])
    expect(sectionsOf([line], [[3, 3, 1, 1]])).toEqual([
      { priority: 3, from: 'a', to: 'c' },
      { priority: 1, from: 'c', to: 'e' },
    ])
    expect(sectionsOf([line], [[2, 2, 2, 2]])).toEqual([{ priority: 2 }])
    expect(sectionsOf([line], [[undefined, undefined, undefined, undefined]])).toEqual([])
  })
  it('name the right part of a loop that comes back to a point', () => {
    const loop = ['a', 'b', 'c', 'd', 'b', 'e']
    const spread = [[undefined, 4, 4, 4, 4] as const].map((s) => [...s])
    const sections = sectionsOf([loop], spread)
    expect(spreadOf([loop], sections)).toEqual(spread)
  })
  it('go the short way along a path with a branch', () => {
    const lines = [line, ['c', 'x', 'y']]
    expect([...wayAlong(lines, 'y', 'e', () => 1)].sort()).toEqual(['0:2', '0:3', '1:0', '1:1'])
    expect(wayAlong(lines, 'a', 'nowhere', () => 1).size).toBe(0)
  })
  it('stay on what is left when the line changes', () => {
    const own: SnowSection[] = [{ priority: 2, from: 'b', to: 'd' }]
    const fit = (now: string[][]) => carriedOver([line], own, now, () => 1)
    expect(fit([['a', 'b', 'new', 'c', 'd', 'e']])).toEqual(own)
    expect(fit([['a', 'b', 'd', 'e']])).toEqual(own)
    expect(fit([['a', 'c', 'd', 'e']])).toEqual([{ priority: 2, from: 'a', to: 'd' }])
    expect(fit([['a', 'b', 'c', 'd', 'e', 'f']])).toEqual(own)
    expect(
      fit([
        ['a', 'b'],
        ['c', 'd', 'e'],
      ]),
    ).toEqual([{ priority: 2, from: 'c', to: 'd' }])
    expect(carriedOver([line], [{ priority: 1 }], [['a', 'b', 'z']], () => 1)).toEqual([{ priority: 1 }])
  })
})

describe('snow clearing in the path editor', () => {
  it('sets a whole path, a section over it, and none again', () => {
    const { desk, id, nodes } = made()
    const whole = on(setSnow(desk, route(desk, id), 4))
    expect(snowOf(whole, id)).toEqual([{ priority: 4 }])
    // Chosen from its far end, a section is the same.
    const span = { from: nodes[4], to: nodes[2] }
    const part = on(setSnow(whole, route(whole, id), 1, span))
    expect(snowOf(part, id)).toEqual([
      { priority: 4, from: nodes[0], to: nodes[2] },
      { priority: 1, from: nodes[2], to: nodes[4] },
      { priority: 4, from: nodes[4], to: nodes[5] },
    ])
    expect(spanSnow(part, route(part, id))).toBe('mixed')
    expect(spanSnow(part, route(part, id), span)).toBe(1)
    expect(spanMetres(part, route(part, id), span)).toBeCloseTo(40, 0)
    const none = on(setSnow(part, route(part, id), undefined, span))
    expect(snowOf(none, id)).toHaveLength(2)
    expect(setSnow(none, route(none, id))?.snow?.sections).toEqual({})
    expect(pathProblems(part)).toEqual([])
  })
  it('sets a section of a road by the places in its line', () => {
    const road = roads.find((r) => r.name === 'Campus Ring Road' && r.line.length > 20)!
    const desk = on(setSnow(start, route(start, road.id), 2, { from: 3, to: 9 }))
    expect(desk.edits.snow!.sections).toEqual({ [road.id]: [{ priority: 2, from: 3, to: 9 }] })
    expect(pathProblems(desk)).toEqual([])
    const { features } = snowLines({ walks, curves: new Map(), nameOf }, desk.edits.snow!, roads)
    expect(features).toHaveLength(1)
    expect(features[0].geometry.coordinates).toEqual(road.line.slice(3, 10))
  })
  it('moves a section with its path when points are added, taken out and joined', () => {
    const { desk, id, nodes } = sectioned()
    const own = [{ priority: 2, from: nodes[1], to: nodes[3] }]
    const edge = current(desk).edges.find((e) => e.from === nodes[1] && e.to === nodes[2])!
    const bent = on(addBend(desk, edge.id, placeOf(desk, nodes[1])!).edits)
    expect(pathLinesNow(bent, id)[0]).toHaveLength(7)
    expect(snowOf(bent, id)).toEqual(own)
    // The point it ended at is gone, so it ends at the next one that the longer part reaches.
    expect(snowOf(on(removePoint(desk, id, nodes[2])), id)).toEqual(own)
    const shorter = on(removePoint(desk, id, nodes[3]))
    expect(pathProblems(shorter)).toEqual([])
    expect(snowOf(shorter, id)[0]).toMatchObject({ priority: 2, from: nodes[1] })
    // Past its end the path has no priority, unless all of it has one.
    const [lng, lat] = placeOf(desk, nodes[5])!
    const longer = extendPath(desk, id, nodes[5], [{ node: nodes[5] }, { at: [lng, lat + 20 * metre] }])
    expect(snowOf(on(longer), id)).toEqual(own)
    // An end dropped on another path takes the section with it.
    const last = on(setSnow(desk, route(desk, id), 3, { from: nodes[4], to: nodes[5] }))
    const other = pathLinesNow(start, 'L01')[0][3]
    const joined = on(joinPoint(last, id, nodes[5], { node: other }))
    expect(snowOf(joined, id).at(-1)).toEqual({ priority: 3, from: nodes[4], to: other })
    expect(pathProblems(joined)).toEqual([])
  })
  it('splits a section that is cut, and forgets that of a new path that is removed', () => {
    const { desk, id, nodes } = sectioned()
    const whole = on(setSnow(desk, route(desk, id), 2, { from: nodes[0], to: nodes[4] }))
    const edge = current(whole).edges.find((e) => e.from === nodes[1] && e.to === nodes[2])!
    const cut = on(removeStretch(whole, id, edge.id))
    expect(snowOf(cut, id)).toEqual([
      { priority: 2, from: nodes[0], to: nodes[1] },
      { priority: 2, from: nodes[2], to: nodes[4] },
    ])
    expect(removePath(whole, id).snow!.sections).toEqual({})
  })
  it('keeps the sections of a reviewed path that is taken out or put back', () => {
    const plan = on(shipped)
    const id = allPaths(plan).find((p) => snowOf(plan, p).some((s) => s.from) && !pathHeld(plan, p))!
    const gone = on(removePath(plan, id))
    expect(pathLinesNow(gone, id)).toEqual([])
    expect(pathProblems(gone).filter((p) => p.snow)).toEqual([])
    expect(snowOf(on(revertPath(gone, id)), id)).toEqual(snowOf(plan, id))
    // A point is taken out, and the path is put back as reviewed.
    const node = pathLinesNow(plan, id)[0].find((n) => !pointHeld(plan, id, n))!
    const without = on(removePoint(plan, id, node))
    expect(pathProblems(without).filter((p) => p.snow)).toEqual([])
    expect(pathProblems(on(revertPath(without, id)))).toEqual([])
  })
  it('lists what differs from the project and puts one route back', () => {
    const plan = on(shipped)
    const changed = on(setSnowMany(plan, ['L03', 'L16'], 4))
    expect(differentSnow(changed.edits, shipped)).toEqual(['L03', 'L16'])
    const back = on(revertSnow(changed, shipped, 'L03'))
    expect(differentSnow(back.edits, shipped)).toEqual(['L16'])
    expect(revertSnow(back, shipped, 'L16')).toEqual(shipped)
  })
  it('says what is wrong with a plan before it can be saved', () => {
    const wrong = (sections: Record<string, SnowSection[]>) =>
      pathProblems(on({ ...start.edits, snow: { walks: {}, sections } })).map((p) => p.snow)
    expect(wrong({ U77: [{ priority: 1 }] })).toEqual(['U77'])
    expect(wrong({ '1-0': [{ priority: 1 }] })).toEqual(['1-0'])
    expect(wrong({ L03: [{ priority: 1, from: 'n0000', to: 'n0001' }] })).toEqual(['L03'])
    expect(wrong({ [roads[0].id]: [{ priority: 1, from: 0, to: 99 }] })).toEqual([roads[0].id])
    expect(wrong({ L03: [{ priority: 1 }] })).toEqual([])
  })
})

describe('the snow clearing in the project’s file', () => {
  it('comes back from an export as it went', () => {
    expect(formatEdits(shipped)).toBe(text('./path-edits.json'))
    expect(readPaths(on(shipped), formatEdits(shipped))).toEqual(shipped)
  })
  it('is kept when an older file without it is imported', () => {
    const { snow, ...older } = shipped
    expect(readPaths(on(shipped), JSON.stringify(older))?.snow).toEqual(snow)
  })
  it('refuses what it cannot be sure of', () => {
    const { snow } = shipped
    const file = (sections: unknown, more = {}) => readEdits({ ...shipped, snow: { walks: {}, sections, ...more } })
    expect(file({ L01: [{ priority: 5 }] })).toBeUndefined()
    expect(file({ L01: [{ priority: 1, from: 'n0001' }] })).toBeUndefined()
    expect(file({ L01: [{ priority: 1, from: 1, to: 2 }] })).toBeUndefined()
    expect(file({ '1-0': [{ priority: 1, from: 'n0001', to: 'n0002' }] })).toBeUndefined()
    expect(file({}, { walks: { S01: { name: 'x', line: [[1, 2]] } } })).toBeUndefined()
    expect(file({ L01: [{ priority: 1, colour: 'red' }] })?.snow?.sections).toEqual({ L01: [{ priority: 1 }] })
    expect(readEdits({ ...shipped, snow })).toEqual(shipped)
  })
  it('keeps both sides when the project changed as well', () => {
    const base = shipped
    const mine = setSnowMany(on(base), ['L03'], 4)
    const theirs = setSnowMany(on(base), ['L16'], 1)
    const { edits, both } = ontoPaths(base, mine, theirs)
    expect(both).toEqual([])
    expect(edits.snow!.sections).toMatchObject({ L03: [{ priority: 4 }], L16: [{ priority: 1 }] })
    expect(ontoPaths(base, mine, setSnowMany(on(base), ['L03'], 2)).both).toEqual(['L03'])
  })
  it('fits the campus paths and draws them without a gap or a doubled line', () => {
    const network = createWalking(packet, paths, approaches, shipped)
    expect(pathProblems(on(shipped))).toEqual([])
    const { features } = snowLines(network, network.snow!, roads)
    expect(new Set(features.map((f) => f.properties.priority))).toEqual(new Set([1, 2, 3, 4]))
    expect(features.every((f) => f.geometry.coordinates.length > 1)).toBe(true)
    // Where a line follows a path, it is the path's own line.
    const own = features.find((f) => f.properties.id === 'L16')!
    const drawn = network.walks.edges.filter((e) => e.sourceRoute === 'L16')
    const ends = [drawn[0].from, drawn.at(-1)!.to].map((n) => network.walks.nodes[n].coordinate)
    expect([own.geometry.coordinates[0], own.geometry.coordinates.at(-1)]).toEqual(ends)
    const pieces = features.flatMap((f) =>
      f.geometry.coordinates.slice(1).map((to, i) => [f.geometry.coordinates[i], to].map(String).sort().join('|')),
    )
    expect(new Set(pieces).size).toBe(pieces.length)
    // UNBC's four totals. The lines leave out hydrants, pads at doors and the areas round them.
    const { x_m_per_degree: mx, y_m_per_degree: my } = walks.projection
    const metres = [0, 0, 0, 0]
    for (const { geometry, properties } of features)
      geometry.coordinates.slice(1).forEach(([x, y], i) => {
        const [u, v] = geometry.coordinates[i]
        metres[properties.priority - 1] += Math.hypot((x - u) * mx, (y - v) * my)
      })
    for (const [i, total] of [627, 1609, 860, 2472].entries())
      expect(Math.abs(metres[i] / total - 1)).toBeLessThan(0.12)
  })
  it('is never part of the walking network', () => {
    const [a, b] = [shipped, { ...shipped, snow: undefined }].map((edits) =>
      createWalking(packet, paths, approaches, edits),
    )
    expect(a.walks).toEqual(b.walks)
  })
})
