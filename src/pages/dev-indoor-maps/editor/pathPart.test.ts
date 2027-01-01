import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import type { CampusPaths } from '../campusPaths'
import { doorRows } from '../doorDraft'
import type { ApproachPacket } from '../entrances'
import { addPath, allPaths, current, heldPlaces, pathHeld, pathLinesNow, placeOf } from '../pathDraft'
import { emptyEdits } from '../pathEdits'
import type { PathDesk } from '../pathDraft'
import { readRoads } from '../snow'
import { createWalking, type TrailPacket } from '../walking'
import { middleOf, NEARLY, nearlyJoined, pathChecks, pathSelection, searchPaths, type PathContext } from './pathPart'

const load = (file: string) => JSON.parse(readFileSync(new URL('../' + file, import.meta.url), 'utf8'))
const packet: TrailPacket = load('trails.json')
const approaches: ApproachPacket = load('approaches.json')
const walks = createWalking(packet, load('campus-paths.json') as CampusPaths, approaches).reviewed
const start: PathDesk = { walks, held: heldPlaces(walks, approaches), edits: emptyEdits(packet.sourceSha256) }
const nameOf = (id: string) => 'Path ' + id
const context = (more: Partial<PathContext> = {}): PathContext => ({
  desk: start,
  preview: { apart: [], wrong: [] },
  nameOf,
  tool: { join: true, show: 0 },
  act: vi.fn(),
  choose: vi.fn(),
  goTo: vi.fn(),
  fit: vi.fn(),
  ...more,
})
const run = (own: PathContext, id: string) =>
  [
    ...pathChecks(own)
      .find((check) => check.id === id)!
      .run(),
  ].filter((problem) => !!problem)
const open = allPaths(start).filter((id) => !pathHeld(start, id))
const metre = 1 / walks.projection.y_m_per_degree

describe('the paths’ part of the search', () => {
  it('finds a path by its name and a door by its room, and opens each in its step', () => {
    const own = context()
    const [first] = searchPaths(own, open[0])
    expect(first).toMatchObject({ id: open[0], kind: 'Paths' })
    first.open()
    expect(own.goTo).toHaveBeenLastCalledWith('paths')
    expect(own.choose).toHaveBeenLastCalledWith({ path: open[0], show: true })
    const row = doorRows(start).find((r) => r.path)!
    const door = searchPaths(own, 'door ' + row.room).find(({ kind, id }) => kind === 'Doors' && id === row.room)!
    door.open()
    expect(own.goTo).toHaveBeenLastCalledWith('doors', { reveal: true })
    expect(own.choose).toHaveBeenLastCalledWith({ path: row.path, node: row.to, at: [row.door], show: true })
  })
})

describe('snow clearing', () => {
  const desk: PathDesk = { ...start, roads: readRoads(load('unbc-roads.geojson')) }
  const road = desk.roads![0]
  it('finds a road by its number and opens its snow clearing', () => {
    const own = context({ desk })
    const [found] = searchPaths(own, road.id).filter(({ kind }) => kind === 'Snow clearing')
    expect(found).toMatchObject({ id: road.id })
    found.open()
    expect(own.goTo).toHaveBeenLastCalledWith('paths')
    expect(own.choose).toHaveBeenLastCalledWith({ snow: { id: road.id }, show: true })
  })
  it('opens the route a check is about', () => {
    const wrong = [{ snow: road.id, message: 'Made-up reason' }]
    const own = context({ desk, preview: { apart: [], wrong } as unknown as PathContext['preview'] })
    const [problem] = run(own, 'paths-wrong')
    problem.show!()
    expect(own.choose).toHaveBeenLastCalledWith(expect.objectContaining({ snow: { id: road.id } }))
  })
  it('steps back from the end of a section to the list, one at a time', () => {
    let snow: object | undefined = { id: road.id, section: true, from: 0, to: 2 }
    const steps = []
    while (snow && steps.length < 9) {
      const own = context({ desk, tool: { join: true, show: 0, snow } })
      pathSelection(own)!.clear!()
      snow = vi.mocked(own.choose).mock.calls[0][0]?.snow
      steps.push(snow)
    }
    expect(steps).toEqual([
      { id: road.id, section: true, from: 0 },
      { id: road.id, section: true },
      { id: road.id },
      {},
      undefined,
    ])
  })
})

describe('the paths’ checks', () => {
  it('find an end drawn just short of a path, and not one further off', () => {
    const known = [...nearlyJoined(start)].filter((end) => !!end).length
    // Beside the middle of a stretch, away from every point of it.
    const beside = (metres: number) => {
      const { edges, nodes } = current(start)
      for (const edge of edges) {
        if (!edge.sourceRoute) continue
        const [a, b] = [nodes[edge.from].coordinate, nodes[edge.to].coordinate]
        const at: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + metres * metre]
        const far: [number, number] = [at[0], at[1] + 5000 * metre]
        const desk = { ...start, edits: addPath(start, [{ at }, { at: far }], 'Made up').edits }
        const found = [...nearlyJoined(desk)].filter((end) => !!end)
        if (found.length > known) return found.find(({ path }) => !allPaths(start).includes(path))
      }
      return undefined
    }
    expect(beside(1)?.metres).toBeLessThanOrEqual(1)
    const all = [...nearlyJoined(start)].filter((end) => !!end)
    expect(all.every(({ metres, path, to }) => metres <= NEARLY && path !== to)).toBe(true)
  })
  it('name the paths that are cut off and what stops a save', () => {
    const own = context({
      preview: { apart: [open[0]], wrong: [{ path: open[1], message: 'Made-up reason' }] } as PathContext['preview'],
    })
    expect(run(own, 'paths-apart').map(({ name }) => name)).toEqual([nameOf(open[0])])
    const [wrong] = run(own, 'paths-wrong')
    expect(wrong).toMatchObject({ name: nameOf(open[1]), message: 'Made-up reason' })
    wrong.show!()
    expect(own.goTo).toHaveBeenLastCalledWith('paths', { reveal: false })
  })
})

describe('what is chosen among the paths', () => {
  const id = open.find((path) => pathLinesNow(start, path)[0].length > 2)!
  const node = pathLinesNow(start, id)[0].find((one) => !start.held.nodes.has(one))!

  it('moves a point by metres, under one name for Undo', () => {
    const own = context({ tool: { join: true, show: 0, path: id, node } })
    const chosen = pathSelection(own)!
    chosen.nudge!(0, 1)
    const { edit, field } = vi.mocked(own.act).mock.calls[0][0]
    expect(field).toBe('nudge:' + node)
    const desk = { ...start, edits: edit(start) }
    const [before, after] = [placeOf(start, node)!, placeOf(desk, node)!]
    expect((after[1] - before[1]) / metre).toBeCloseTo(1, 3)
    chosen.clear!()
    expect(own.choose).toHaveBeenLastCalledWith({ path: id })
  })
  it('removes several paths at once, and has no removal when all are needed', () => {
    const own = context({ tool: { join: true, show: 0, many: open.slice(0, 2) } })
    const chosen = pathSelection(own)!
    expect(chosen.name).toBe('2 paths')
    chosen.remove!()
    const edits = vi.mocked(own.act).mock.calls[0][0].edit(start)
    for (const path of open.slice(0, 2)) expect(pathLinesNow({ ...start, edits }, path)).toEqual([])
    const held = allPaths(start).find((path) => pathHeld(start, path))!
    expect(pathSelection(context({ tool: { join: true, show: 0, many: [held] } }))!.remove).toBeUndefined()
  })
  it('is nothing while a line is drawn', () => {
    expect(pathSelection(context({ tool: { join: true, show: 0, path: id, draw: { spots: [] } } }))).toBeUndefined()
  })
  it('gives the middle along a line, not the middle point', () => {
    const [x, y] = placeOf(start, node)!
    const line: [number, number][] = [0, 1, 2, 10].map((m) => [x, y + m * metre])
    expect((middleOf(start, line)![1] - y) / metre).toBeCloseTo(5, 3)
  })
})
