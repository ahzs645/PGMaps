import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { selectIndoorJourney } from '@pgmaps/geo-toolkit/indoor'
import { fitCampus, original, shellHash } from './alignment'
import type { Campus, Floor, Place, Trip } from './campus'
import { campusJourney, type CampusMapData, type Destination } from './campusJourney'
import {
  differentDoors,
  doorMetres,
  doorProblems,
  doorRows,
  doorwayNear,
  linkDoor,
  meetDoor,
  moveDoor,
  onMap,
  placesNear,
  revertDoor,
  unlinkDoor,
} from './doorDraft'
import { entranceCandidates, reviewEntrances, type ApproachPacket } from './entrances'
import proposal from './entrances.json'
import { outdoorLevels } from './outdoorVisibility'
import {
  addPath,
  current,
  fixedPoint,
  heldPlaces,
  joinPoint,
  movePoint,
  ontoPaths,
  pathHeld,
  pathLinesNow,
  pathProblems,
  placeOf,
  removePath,
  type PathDesk,
} from './pathDraft'
import { emptyEdits, formatEdits, readEdits, type PathEdits } from './pathEditsFile'
import { createWalking, type XY } from './walking'

const load = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const [packet, patch, approaches] = [load('./trails.json'), load('./campus-paths.json'), load('./approaches.json')] as [
  Parameters<typeof createWalking>[0],
  NonNullable<Parameters<typeof createWalking>[1]>,
  ApproachPacket,
]
const walks = createWalking(packet, patch, approaches).reviewed
const start: PathDesk = { walks, held: heldPlaces(walks, approaches), edits: emptyEdits(packet.sourceSha256) }
const network = (edits: PathEdits) => createWalking(packet, patch, approaches, edits)
const on = (edits: PathEdits): PathDesk => ({ ...start, edits })
const fit = fitCampus(original)

// The visitor drawing's own stop beside the walk along the north of Building 4.
const room: Place = {
  key: 'stair',
  name: '04-S999',
  description: 'Stairs',
  building: 'Research Laboratory',
  floor: '2',
  local: [-22.26, -13.79],
}
const campus = (edits: PathEdits, places: Place[] = [room]) => ({
  network: network(edits),
  outlineHash: shellHash,
  manifest: { schemaVersion: 1 as const, id: 'unbc', revision: proposal.graph, outline: shellHash },
  directory: {
    pick: (name: string, floor: Floor) =>
      places.find((p) => p.name === name && p.floor === floor) ??
      (name.endsWith('999') ? undefined : { key: name, name, floor, description: '', local: [0, 0] }),
  } as Campus['directory'],
})
/** A new path from beside the room to a point of a path that is there. */
function drawn() {
  const [x, y] = onMap(room.local)
  const { x_m_per_degree: mx, y_m_per_degree: my } = walks.projection
  const near: XY = [x + 9 / mx, y - 2 / my]
  const { edits, id } = addPath(start, [{ at: near }, { node: 'n0256' }], 'To the stairs')
  return { desk: on(edits), path: id!, end: pathLinesNow(on(edits), id!)[0][0] }
}

describe('joining paths to doors', () => {
  it('lists every door that directions use, where the reviewed file has it', () => {
    const rows = doorRows(start)
    expect(rows).toHaveLength(entranceCandidates(network(start.edits)).length)
    expect(rows.every((r) => r.state === 'reviewed' && r.path)).toBe(true)
    // Only the bus loop door is on a stretch rather than at a point.
    expect(rows.filter((r) => !r.to).map((r) => r.room)).toEqual(['06-201'])
    for (const row of rows) if (row.to) expect(doorMetres(start, row), row.room).toBeLessThan(15.5)
    expect(doorProblems(start)).toEqual([])
  })
  it('adds a door at the end of a new path, for directions both ways', () => {
    const { desk, path, end } = drawn()
    const joined = on(linkDoor(desk, room, end))
    expect(doorProblems(joined)).toEqual([])
    expect(pathProblems(joined)).toEqual([])
    const row = reviewEntrances(campus(joined.edits), fit).find((e) => e.room === room.name)!
    expect(row).toMatchObject({ trail: path, target: end, floor: '2', building: 'Research Laboratory', sill: 1 })
    // The line runs from the room's own stop, through the doorway, to the path.
    expect(row.approach[0]).toEqual(onMap(room.local))
    expect(row.approach.at(-1)).toEqual(placeOf(joined, end))
    expect(row.gap).toBeCloseTo(doorMetres(joined, doorRows(joined).find((d) => d.room === room.name)!)!, 1)
    // Nothing was measured outside it, so no height is claimed.
    expect(row.levelAgrees).toBeUndefined()
    expect(network(joined.edits).walkBetween(row.stop, network(joined.edits).anchor('P01'))).toBeTruthy()
    expect(outdoorLevels(network(joined.edits)).size).toBeGreaterThan(0)
    // A room that the indoor map no longer has takes only its own door with it.
    expect(reviewEntrances(campus(joined.edits, []), fit)).toHaveLength(entranceCandidates(network(start.edits)).length)
  })
  it('takes a walk in and out through the added door', async () => {
    const { desk, end } = drawn()
    const { edits } = on(linkDoor(desk, room, end))
    const office: Place = { ...room, key: 'office', name: '04-S998', local: [-22.26, -20] }
    // Indoors, only the added door is joined to the office.
    const directions = async (from: string, to: string): Promise<Trip> => {
      const ends = [from, to].map((key) => [room, office].find((p) => p.key === key)?.local)
      if (!ends[0] || !ends[1]) throw Error('No supported campus link.')
      return { line: ends as XY[], metres: 6, warnings: [], steps: [{ floor: '2', message: 'Hall' }], show: () => {} }
    }
    const data = { ...campus(edits, [room, office]), selectIndoorJourney } as unknown as CampusMapData
    const outdoors = data.network.anchor('P01')
    const go = (from: Destination, to: Destination) =>
      campusJourney(
        { view: { directions }, campus: data, from, to, profile: 'walk', outside: true },
        new AbortController().signal,
      )
    const [into, out] = [await go(outdoors, office), await go(office, outdoors)]
    for (const trip of [into, out]) {
      expect(trip.overview!.doors.map((d) => d.name)).toEqual([room.name])
      expect(trip.metres).toBeGreaterThan(6)
    }
    expect(into.steps.at(-1)!.message).toBe('Hall')
    expect(out.steps[0].message).toBe('Hall')
    expect(out.metres).toBeCloseTo(into.metres)
  })
  it('follows the path point as it moves or joins another path, and says when the two part', () => {
    const { desk, path, end } = drawn()
    const joined = on(linkDoor(desk, room, end))
    const [x, y] = placeOf(joined, end)!
    const moved = on(movePoint(joined, end, [x + 0.001, y]))
    expect(doorProblems(moved)).toMatchObject([
      { door: room.name, message: expect.stringMatching(/^This door is \d+ m/) },
    ])
    const onto = joinPoint(joined, path, end, { node: 'n0245' })
    expect(onto.doors?.[room.name]?.to).toBe('n0245')
    const gone = on(removePath(joined, path))
    expect(doorProblems(gone)).toMatchObject([{ door: room.name, message: expect.stringMatching(/gone/) }])
    // Until it is put right the rest of the map still works.
    expect(entranceCandidates(network(gone.edits)).some((e) => e.room === room.name)).toBe(false)
  })
  it('moves the doorway of an added door only', () => {
    const { desk, end } = drawn()
    const joined = on(linkDoor(desk, room, end))
    const [x, y] = onMap(room.local)
    const at: XY = [x + 0.00004, y]
    const door = doorRows(on(moveDoor(joined, room.name, at))).find((d) => d.room === room.name)!.door
    expect(door[0]).toBeCloseTo(at[0], 7)
    expect(door[1]).toBeCloseTo(at[1], 7)
    expect(moveDoor(joined, '04-238', at)).toBe(joined.edits)
  })
  it('joins a reviewed door to another point, which frees the one it had', () => {
    const { room: name, trail, target } = approaches.candidates.find((e) => e.room === '03-1052')!
    const place = { name, floor: '2' as const, local: [0, 0] as XY }
    expect(fixedPoint(start, target)).toMatch(/door/)
    const other = walks.edges.find((e) => e.sourceRoute === trail && e.from !== target && e.to !== target)!.from
    const joined = on(linkDoor(start, place, other))
    expect(joined.edits.doors).toEqual({ [name]: { to: other } })
    expect(fixedPoint(joined, target)).toBeUndefined()
    expect(pathHeld(joined, trail)).toBeUndefined()
    expect(entranceCandidates(network(joined.edits)).find((e) => e.room === name)).toMatchObject({ target: other })
    expect(linkDoor(joined, place, target).doors).toBeUndefined()
    const off = on(unlinkDoor(start, name))
    expect(off.edits.doors).toEqual({ [name]: null })
    expect(doorRows(off).find((d) => d.room === name)!.state).toBe('off')
    expect(entranceCandidates(network(off.edits)).some((e) => e.room === name)).toBe(false)
    expect(removePath(off, trail)).not.toBe(off.edits)
    expect(revertDoor(off, name).doors).toBeUndefined()
    // Its path was taken out meanwhile, so it cannot simply come back.
    expect(pathProblems(on(revertDoor(on(removePath(off, trail)), name)))).not.toEqual([])
  })
  it('snaps a path to a doorway, and keeps the path that the door met before', () => {
    const door = doorRows(start).find((d) => d.room === '03-1052')!
    const [x, y] = door.door
    const away: XY = [x - 0.0004, y + 0.0002]
    expect(doorwayNear(start, [x + 0.00001, y], 2)).toEqual({ at: door.door, door: '03-1052' })
    expect(doorwayNear(start, away, 2)).toBeUndefined()
    // The bus loop door meets the middle of a measured stretch.
    const loop = doorRows(start).find((d) => d.room === '06-201')!
    expect(doorwayNear(start, loop.door, 1)).toBeUndefined()

    const { edits, id } = addPath(start, [{ at: away }, { at: door.door, door: '03-1052' }], 'Spur')
    const node = pathLinesNow(on(edits), id!)[0].at(-1)!
    const met = on(meetDoor(on(edits), '03-1052', node))
    const after = doorRows(met).find((d) => d.room === '03-1052')!
    expect(after).toMatchObject({ to: node, state: 'moved' })
    expect(doorMetres(met, after)!).toBeLessThan(doorMetres(start, door)!)
    // The old path runs on to the doorway, so both reach the door there.
    expect(pathLinesNow(met, door.path!).flat()).toEqual(expect.arrayContaining([door.to, node]))
    expect([...pathProblems(met), ...doorProblems(met)]).toEqual([])
    // A walk to the door from the new path's far end, and from the rest of campus.
    const review = reviewEntrances(campus(met.edits), fit).filter((e) => e.room === '03-1052')
    expect(review).toHaveLength(1)
    expect(review[0].approach.at(-1)).toEqual(placeOf(met, node))
    const walk = network(met.edits)
    expect(walk.walkBetween(review[0].stop, walk.anchor('P01'))).toBeTruthy()
    const far = pathLinesNow(met, id!)[0][0]
    const linked = new Set([far])
    for (let size = 0; size < linked.size; ) {
      size = linked.size
      for (const e of current(met).edges)
        if (linked.has(e.from) || linked.has(e.to)) [e.from, e.to].forEach((n) => linked.add(n))
    }
    expect(linked.has(current(met).anchors.P01)).toBe(true)
    // Doing it again changes nothing.
    expect(meetDoor(met, '03-1052', node)).toBe(met.edits)
  })
  it('saves, reads and merges the doors with the paths', () => {
    const { desk, end } = drawn()
    const mine = on(linkDoor(desk, room, end)).edits
    expect(readEdits(JSON.parse(formatEdits(mine)))).toEqual(mine)
    expect(formatEdits(start.edits)).not.toMatch(/doors/)
    const bad = (link: unknown) => readEdits({ ...mine, doors: { [room.name]: link } })
    for (const link of [{}, { to: 'x' }, { to: end, floor: '9', at: [0, 0], door: [0, 0] }, { to: end, floor: '2' }])
      expect(bad(link)).toBeUndefined()
    expect(readEdits({ ...mine, doors: { '<b>': null } })).toBeUndefined()
    // Someone else added a point under the same ID meanwhile.
    const file = on(addPath(start, [{ at: [-122.8135, 53.8905] }, { node: 'n0245' }], 'Theirs').edits)
    const { edits, both } = ontoPaths(start.edits, mine, { ...file.edits, doors: { '04-238': null } })
    expect(both).toEqual([])
    expect(edits.doors?.['04-238']).toBeNull()
    expect(edits.points[edits.doors![room.name]!.to]).toEqual(mine.points[end])
    expect(differentDoors(on(edits), file.edits)).toEqual(['04-238', room.name])
  })
  it('offers what is close to a point, nearest first', () => {
    const { desk, end } = drawn()
    const far: Place = { ...room, name: '10-2036', local: [-19.7, -177.3] }
    expect(placesNear(desk, end, [far, room]).map((p) => p.place.name)).toEqual([room.name])
    expect(current(desk).nodes[end]).toBeTruthy()
  })
  it('keeps the project’s own file sound', () => {
    const edits = readEdits(load('./path-edits.json'))!
    expect(doorProblems(on(edits))).toEqual([])
  })
})
