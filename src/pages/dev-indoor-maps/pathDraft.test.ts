import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { CampusPaths } from './campusPaths'
import type { CampusMapData } from './campusJourney'
import type { ApproachPacket } from './entrances'
import {
  addBend,
  addPath,
  allPaths,
  apart,
  changePaths,
  current,
  cutOff,
  describePath,
  differentPaths,
  drawingOf,
  dropPoint,
  extendPath,
  heldPlaces,
  importLines,
  joinPoint,
  linesIn,
  metresOf,
  movePoint,
  ontoPaths,
  pathHeld,
  pathLinesNow,
  pathProblems,
  placeOf,
  pointHeld,
  readPaths,
  redoPaths,
  removePath,
  removePoint,
  removeStretch,
  revertPath,
  spotNear,
  startPaths,
  touchedPaths,
  undoPaths,
  type PathDesk,
} from './pathDraft'
import { applyEdits, edgesByPath, emptyEdits, formatEdits, readEdits, type PathEdits } from './pathEdits'
import { outdoorLevels } from './outdoorVisibility'
import { readRoute } from './routeLink'
import { createTrailData } from './TrailLayers'
import { createWalking, type TrailPacket, type XY } from './walking'

const text = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8')
const load = (file: string) => JSON.parse(text(file))
const packet: TrailPacket = load('./trails.json')
const patch: CampusPaths = load('./campus-paths.json')
const approaches: ApproachPacket = load('./approaches.json')
const base = createWalking(packet, patch, approaches)
const walks = base.reviewed
const start: PathDesk = { walks, held: heldPlaces(walks, approaches), edits: emptyEdits(packet.sourceSha256) }
const network = (edits: PathEdits) => createWalking(packet, patch, approaches, edits)
const on = (edits: PathEdits): PathDesk => ({ ...start, edits })
const middle = (desk: PathDesk, edge: string): XY => {
  const { from, to } = current(desk).edges.find((e) => e.id === edge)!
  const [a, b] = [placeOf(desk, from)!, placeOf(desk, to)!]
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
}
const metres = (n: number, [x, y]: XY): XY => [x, y + n / packet.projection.y_m_per_degree]
/** An open stretch of trail that nothing is measured from. */
const edge = 'e0060'
const trail = walks.edges.find((e) => e.id === edge)!.sourceRoute!

describe('the saved path changes', () => {
  it('apply to the reviewed paths with nothing to fix', () => {
    const saved = readEdits(load('./path-edits.json'))!
    expect(saved).toBeDefined()
    expect(formatEdits(saved)).toBe(text('./path-edits.json'))
    expect(pathProblems(on(saved))).toEqual([])
    createTrailData(network(saved))
  })
})

describe('editing paths', () => {
  it('leaves the network as it was without changes', () => {
    expect(applyEdits(walks, start.edits).walks).toBe(walks)
    expect(pathProblems(start)).toEqual([])
    expect(cutOff(start)).toEqual([])
    expect(touchedPaths(start)).toEqual([])
    for (const [id, edges] of edgesByPath(walks)) expect(pathLinesNow(start, id), id).toHaveLength(edges.length ? 1 : 0)
  })
  it('measures a moved point again and nothing else', () => {
    const { from } = walks.edges.find((e) => e.id === edge)!
    const moved = on(movePoint(start, from, metres(3, placeOf(start, from)!)))
    const changed = current(moved).edges.filter((e, i) => e !== walks.edges[i])
    expect(changed.length).toBeGreaterThan(0)
    expect(changed.every((e) => e.from === from || e.to === from)).toBe(true)
    expect(touchedPaths(moved)).toContain(trail)
    expect(revertPath(moved, trail)).toEqual(start.edits)
  })
  it('adds a bend, keeps links to the old stretch working, and takes it out again', () => {
    const at = metres(2, middle(start, edge))
    const { edits, node } = addBend(start, edge, at)
    const bent = on(edits)
    expect(pathLinesNow(bent, trail)[0]).toHaveLength(pathLinesNow(start, trail)[0].length + 1)
    expect(current(bent).edges.some((e) => e.id === edge)).toBe(false)
    expect(metresOf(bent, pathLinesNow(bent, trail))).toBeGreaterThan(metresOf(start, pathLinesNow(start, trail)))
    const campus = { network: network(edits), directory: { search: () => [] } } as unknown as CampusMapData
    const saved = readRoute(campus, '?from=P01&to=' + edge + '@0.25')!.to
    expect('coordinate' in saved && saved.coordinate).toBeTruthy()
    const back = removePoint(bent, trail, node!)
    expect(back.points).toEqual({})
    expect(current(on(back)).edges.map((e) => e.id)).toEqual(walks.edges.map((e) => e.id))
  })
  it('keeps other paths joined to one that is put back as reviewed', () => {
    const from = middle(start, edge)
    const drawn = on(addPath(start, [{ edge, at: from }, { at: metres(6, from) }], 'Short cut').edits)
    const joint = pathLinesNow(drawn, 'U01')[0][0]
    const back = on(revertPath(drawn, trail))
    expect(cutOff(back)).toEqual([])
    expect(pathProblems(back)).toEqual([])
    expect(pathLinesNow(back, trail)[0]).toContain(joint)
    expect(metresOf(back, pathLinesNow(back, trail))).toBeCloseTo(metresOf(start, pathLinesNow(start, trail)), 2)
    // Nothing more to put back.
    expect(revertPath(back, trail)).toBe(back.edits)
  })
  it('moves the joint with the path when it was put back from somewhere else', () => {
    const { edits, node } = addBend(start, edge, middle(start, edge))
    const moved = on(movePoint(on(edits), node!, metres(5, middle(start, edge))))
    const drawn = on(addPath(moved, [{ node: node! }, { at: metres(12, middle(start, edge)) }], 'Short cut').edits)
    const back = on(revertPath(drawn, trail))
    expect(cutOff(back)).toEqual([])
    expect(apart(back, placeOf(back, node!)!, placeOf(moved, node!)!)).toBeLessThanOrEqual(5)
    expect(metresOf(back, pathLinesNow(back, trail))).toBeCloseTo(metresOf(start, pathLinesNow(start, trail)), 2)
  })
  it('joins a path again to one that was taken out and put back', () => {
    const free = allPaths(start).find(
      (id) => !pathHeld(start, id) && current(start).edges.some((e) => e.sourceRoute === id),
    )!
    const own = current(start).edges.find((e) => e.sourceRoute === free)!.id
    const from = middle(start, own)
    const drawn = on(addPath(start, [{ edge: own, at: from }, { at: metres(6, from) }], 'Short cut').edits)
    const out = on(removePath(drawn, free))
    expect(pathLinesNow(out, free)).toEqual([])
    const back = on(revertPath(out, free))
    expect(pathLinesNow(back, free).flat()).toContain(pathLinesNow(drawn, 'U01')[0][0])
    expect(cutOff(back)).not.toContain('U01')
  })
  it('joins a new path only where it lands on another, and routes over it', () => {
    const from = middle(start, edge)
    const across = metres(12, from)
    const { edits, id } = addPath(start, [{ edge, at: from }, { at: metres(6, from) }, { at: across }], 'Short cut')
    const desk = on(edits)
    expect(id).toBe('U01')
    expect(pathProblems(desk)).toEqual([])
    expect(cutOff(desk)).toEqual([])
    const map = network(edits)
    expect(map.nameOf('U01')).toBe('Short cut')
    const trip = map.walkBetween(map.anchor('P01'), map.anchor('U01'))!
    expect(trip.steps.at(-1)!.id).toBe('U01')
    expect(trip.steps.at(-1)!.metres).toBeCloseTo(12, 1)
    const longer = on(extendPath(desk, 'U01', pathLinesNow(desk, 'U01')[0].at(-1)!, [{ at: metres(20, from) }]))
    expect(metresOf(longer, pathLinesNow(longer, 'U01'))).toBeCloseTo(20, 1)
    // Taking the new path out leaves the junction as a plain point of the trail.
    expect(removePath(desk, 'U01').paths.U01).toBeUndefined()
  })
  it('says when a new path meets nothing', () => {
    const at = metres(15, middle(start, edge))
    const desk = on(addPath(start, [{ at }, { at: metres(5, at) }], 'Island').edits)
    expect(cutOff(desk)).toEqual(['U01'])
    const [end] = pathLinesNow(desk, 'U01')[0]
    const spot = spotNear(desk, middle(start, edge), 1, { path: 'U01', node: end })
    const joined = on(joinPoint(desk, 'U01', end, spot))
    expect(cutOff(joined)).toEqual([])
    expect(pathProblems(joined)).toEqual([])
  })
  it('puts two points of one drawing on the same stretch', () => {
    const { from, to } = walks.edges.find((e) => e.id === edge)!
    const [a, b] = [placeOf(start, from)!, placeOf(start, to)!]
    const at = (t: number): XY => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
    const { edits } = addPath(start, [{ edge, at: at(0.2) }, { at: metres(5, at(0.5)) }, { edge, at: at(0.8) }], 'Loop')
    expect(pathProblems(on(edits))).toEqual([])
    expect(pathLinesNow(on(edits), trail)[0]).toHaveLength(pathLinesNow(start, trail)[0].length + 2)
  })
  it('closes a path without losing its line, and cuts a stretch out', () => {
    const closed = on(describePath(start, 'L12', { closed: true, note: 'Winter' }))
    expect(network(closed.edits).choices).not.toContain('L12')
    expect(pathLinesNow(closed, 'L12')).toEqual(pathLinesNow(start, 'L12'))
    expect(describePath(closed, 'L12', { closed: undefined, note: '' })).toEqual(start.edits)
    const cut = on(removeStretch(start, trail, edge))
    expect(current(cut).edges.some((e) => e.id === edge)).toBe(false)
    expect(pathProblems(cut)).toEqual([])
  })
  it('keeps door ends, the raised walk and measured stairs where they are', () => {
    for (const { trail: path, target } of approaches.candidates) {
      expect(pathHeld(start, path), path).toBeTruthy()
      expect(removePath(start, path)).toBe(start.edits)
      expect(movePoint(start, target, [0, 0])).toBe(start.edits)
      expect(pointHeld(start, path, target)).toMatch(/door/)
    }
    expect(removeStretch(start, 'L11', 'e0236')).toBe(start.edits)
    expect(addBend(start, 'e0236', middle(start, 'e0236')).node).toBeUndefined()
    // An imported file can still ask for it.
    expect(
      pathProblems(on({ ...start.edits, paths: { W24: null } }))
        .map((p) => p.message)
        .join(),
    ).toMatch(/door/)
    expect(pathProblems(on({ ...start.edits, points: { n0313: [-122.81, 53.89] } }))).not.toEqual([])
  })
  // Slow, as it builds the whole map once for each path.
  it('builds the map, its levels and its routes after any single change', () => {
    const paths = [...edgesByPath(walks).keys()]
    let removed = 0
    for (const id of paths) {
      const edits = removePath(start, id)
      if (edits === start.edits) continue
      removed++
      expect(pathProblems(on(edits)), id).toEqual([])
      const map = network(edits)
      createTrailData(map)
      expect(map.choices).not.toContain(id)
    }
    expect(removed).toBeGreaterThan(10)
    let bent = start
    for (const { id } of walks.edges.filter((e) => e.sourceRoute)) {
      const [x, y] = middle(bent, id)
      const next = addBend(bent, id, [x + 5e-6, y + 2e-6])
      bent = on(next.edits)
    }
    expect(pathProblems(bent)).toEqual([])
    expect(outdoorLevels(network(bent.edits)).size).toBe(current(bent).edges.length)
    createTrailData(network(bent.edits))
    expect(new Set(current(bent).edges.map((e) => e.id)).size).toBe(current(bent).edges.length)
  }, 30_000)
  it('reads back what it writes, and refuses another kind of file', () => {
    const { edits } = addPath(start, [{ edge, at: middle(start, edge) }, { at: metres(9, middle(start, edge)) }], 'New')
    const named = describePath(on(edits), 'L07', { name: 'Library walk', kind: 'road' })
    expect(readEdits(JSON.parse(formatEdits(named)))).toEqual(named)
    expect(formatEdits(readEdits(JSON.parse(formatEdits(named)))!)).toBe(formatEdits(named))
    for (const other of [
      null,
      [],
      {},
      { version: 1 },
      { groups: [] },
      { ...named, paths: { U01: { lines: [['n1']] } } },
    ])
      expect(readEdits(other)).toBeUndefined()
    expect(pathProblems(on({ ...named, trails: 'x' }))).toHaveLength(1)
  })
  it('takes lines from a drawing and gives the paths back as one', () => {
    const from = middle(start, edge)
    const { edits, added, skipped } = importLines(start, [
      { name: 'Drawn', points: [metres(1, from), metres(8, from)] },
      {
        name: 'Elsewhere',
        points: [
          [-123, 49],
          [-123, 49.1],
        ],
      },
    ])
    expect([added, skipped]).toEqual([['U01'], 1])
    expect(cutOff(on(edits))).toEqual([])
    const drawing = drawingOf(on(edits), network(edits).nameOf)
    expect(drawing.features).toHaveLength(edgesByPath(walks).size + 1)
    expect(drawing.features.at(-1)!.properties).toEqual({ id: 'U01', name: 'Drawn' })
  })
  it('takes its own drawing back, with only what was changed in it', () => {
    const name = network(start.edits).nameOf
    const drawing = drawingOf(start, name)
    const read = () => linesIn(structuredClone(drawing), 'file').lines
    expect(importLines(start, read())).toEqual({ edits: start.edits, added: [], redrawn: [], skipped: 0 })
    // One point moved, as another program would.
    const lines = read()
    const line = lines.find((l) => l.id === trail)!
    const was = pathLinesNow(start, trail)[0]
    const k = was.indexOf(walks.edges.find((e) => e.id === edge)!.from)
    line.points[k] = metres(3, line.points[k])
    const moved = importLines(start, lines)
    expect(moved.redrawn).toEqual([trail])
    expect(Object.keys(moved.edits.points)).toEqual([was[k]])
    // One point added. The junctions along the path stay junctions.
    const more = read()
    const longer = more.find((l) => l.id === trail)!
    longer.points.splice(k + 1, 0, metres(1, middle(start, edge)))
    const bent = on(importLines(start, more).edits)
    expect(pathLinesNow(bent, trail)[0].filter((n) => was.includes(n))).toEqual(was)
    expect([pathProblems(bent), cutOff(bent)]).toEqual([[], []])
  })
  it('reads its own file and says what another one is', () => {
    const { edits } = addPath(start, [{ at: middle(start, edge) }, { at: metres(9, middle(start, edge)) }], 'New')
    expect(readPaths(start, formatEdits(edits))).toEqual(edits)
    expect(readPaths(start, '{"type":"FeatureCollection","features":[]}')).toBeUndefined()
    expect(() => readPaths(start, '{')).toThrow(/JSON/)
    expect(() => readPaths(start, '{"groups":[],"sections":{}}')).toThrow(/Edit offices/)
    expect(() => readPaths(start, formatEdits({ ...edits, trails: 'other' }))).toThrow(/another version/)
    expect(() => readPaths(start, formatEdits({ ...edits, points: {} }))).toThrow(/does not give/)
    const shapes = linesIn(
      {
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [0, 0] } },
          {
            type: 'Feature',
            properties: null,
            geometry: {
              type: 'MultiLineString',
              coordinates: [
                [
                  [1, 2, 3],
                  [3, 4],
                ],
                [
                  [5, 6],
                  [7, 8],
                ],
              ],
            },
          },
        ],
      },
      'walks',
    )
    expect(shapes).toEqual({
      other: 1,
      lines: [
        {
          name: 'walks',
          points: [
            [1, 2],
            [3, 4],
          ],
        },
        {
          name: 'walks',
          points: [
            [5, 6],
            [7, 8],
          ],
        },
      ],
    })
  })
  it('puts changes on a newer file, with new IDs for what both added', () => {
    const at = middle(start, edge)
    const mine = describePath(on(addPath(start, [{ at }, { at: metres(5, at) }], 'Mine').edits), 'L07', { note: 'a' })
    const theirs = addPath(start, [{ at: metres(9, at) }, { at: metres(14, at) }], 'Theirs').edits
    const { edits, both } = ontoPaths(start.edits, mine, theirs)
    expect(both).toEqual([])
    expect(
      Object.values(edits.paths)
        .map((p) => p?.name ?? p?.note)
        .sort(),
    ).toEqual(['Mine', 'Theirs', 'a'])
    expect(Object.keys(edits.points)).toHaveLength(4)
    const [a, b] = edits.paths.U02!.lines![0].map((n) => edits.points[n])
    expect([a, b]).toEqual(mine.paths.U01!.lines![0].map((n) => mine.points[n]))
    expect(differentPaths(on(edits), theirs)).toEqual(['L07', 'U02'])
    // Saved by this page, or sent in and added: nothing is left over.
    expect(ontoPaths(start.edits, mine, mine)).toEqual({ edits: mine, both: [] })
    const clash = ontoPaths(start.edits, mine, describePath(start, 'L07', { note: 'b' }))
    expect(clash.both).toEqual(['L07'])
    expect(clash.edits.paths.L07!.note).toBe('a')
  })
  it('joins a dropped point to what it lands on, but leaves a junction as one', () => {
    const at = metres(15, middle(start, edge))
    const desk = on(addPath(start, [{ at }, { at: metres(5, at) }], 'Island').edits)
    const [end] = pathLinesNow(desk, 'U01')[0]
    const target = middle(start, edge)
    const joined = on(dropPoint(desk, 'U01', end, target, { edge, at: target }))
    expect(cutOff(joined)).toEqual([])
    const [junction] = pathLinesNow(joined, 'U01')[0]
    const moved = on(dropPoint(joined, 'U01', junction, metres(2, target), { edge: 'e0061', at: target }))
    expect(cutOff(moved)).toEqual([])
    expect(placeOf(moved, junction)).not.toEqual(placeOf(joined, junction))
  })
  it('undoes and redoes, one step for a run of typing', () => {
    let history = startPaths(start.edits)
    for (const name of ['A', 'Ab', 'Abc'])
      history = changePaths(history, describePath(on(history.now), 'L07', { name }), 'name')
    expect(history.past).toHaveLength(1)
    const back = undoPaths(history)
    expect(back.now).toBe(start.edits)
    expect(redoPaths(back).now.paths.L07!.name).toBe('Abc')
  })
})
