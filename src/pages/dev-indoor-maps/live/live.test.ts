import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from '../alignment'
import { isInside } from '../areaShape'
import type { Campus } from '../campus'
import { campusStats, type StatsPacket } from '../campusStats'
import { mainDoorways, type Doorway } from '../doorOpenings'
import type { DoorSpot } from '../doorPlaces'
import { fallbackGround, floorColours, mainFloorScene, storeyElevation, venueFrame, venueOf } from '../mapFloors'
import { drawingColours } from '../presentation'
import { readDetails } from '../roomAreas'
import { meets, passes, planRound, waysOut, withoutIncident, type Incident } from './incident'
import { buildings } from './buildings'
import { crowdAt, walkersIn } from './cameraPicture'
import { feedOf } from './feed'
import { heatColour, heatField, heatFill } from './heat'
import { frameLive, liveViews, zoomFor } from './liveCamera'
import { liveHit } from './livePaint'
import { doorPanels } from './doorPanels'
import { doorsOf } from './doorsOf'
import { floorsOnly, isOver } from './floorsOnly'
import { fillsOf, pressedOn } from './liveRooms'
import { codeAt, plainRooms, roomFill } from './roomFill'
import { chance, DAY } from './day'
import {
  bookableRooms,
  bookingsOf,
  camerasOf,
  devicesOf,
  doorReading,
  forcedDoor,
  kitOf,
  officesIn,
  officeState,
  priorities,
  roomReading,
  SOON,
  sightOf,
  spread,
  temperatureOf,
  type LiveDoorPlace,
  witness,
  workOrders,
} from './simulate'
import type { XY } from '../walking'
import { during, near, scenarios, storyOf, type ScenarioId } from './scenario'
import { liveModes, liveQuery, liveSelection, simulatedPreview } from './preview'
import { roundOf, trackOf, trailOf, visitedBy, whereAt } from './tracks'

const read = (path: string) => readFileSync(new URL(path, import.meta.url))
const packet: StatsPacket = JSON.parse(new TextDecoder().decode(gunzipSync(read('../campus-stats.bin'))))
const stats = campusStats(packet)
const main = stats.rooms.filter(({ storey }) => venueOf(storey) === 'main')
const [campus, sport, lab] = buildings
const story = (id: ScenarioId, building = campus) => storyOf(stats, building, id)
const normal = story('normal')

describe('Live view shared with Field', () => {
  it('round trips every building, room view and scenario, clearing dependent choices only', () => {
    for (const building of buildings)
      for (const scenario of scenarios)
        for (const mode of liveModes) {
          const params = liveQuery('floor=4&minute=425&look=stacked&from=P01', {
            building: building.id,
            scenario: scenario.id,
            mode: mode.id,
          })
          expect(liveSelection(new URLSearchParams(params))).toEqual({
            building,
            scenario,
            floor: building.start,
            mode: mode.id,
            view: 'stacked',
            at: scenario.at,
          })
          expect(params).not.toContain('from=')
          expect(liveQuery(params)).toBe(params)
        }
    expect(liveQuery('building=sport&floor=14-3&minute=440', { mode: 'feed' })).toContain(
      'floor=14-3&scenario=normal&look=3d&mode=feed&minute=440',
    )
    for (const minute of ['12', '421', '1325', 'later', '-600'])
      expect(liveQuery('building=main&floor=14-2&look=x&mode=1&scenario=unknown&minute=' + minute)).toBe(liveQuery(''))
  })
  it('returns only aggregate readings and counts the same rooms in a stack and its individual floors', () => {
    for (const building of buildings)
      for (const scenario of scenarios) {
        const query = liveQuery('', { building: building.id, scenario: scenario.id })
        const sum = simulatedPreview(stats, liveQuery(query, { look: 'stacked' }))
        const parts = building.floors.map((floor) => simulatedPreview(stats, liveQuery(query, { floor })))
        expect(Object.keys(sum).sort()).toEqual([
          'average',
          'bookable',
          'busy',
          'devices',
          'inUse',
          'offline',
          'people',
        ])
        for (const key of ['bookable', 'busy', 'inUse', 'people', 'devices', 'offline'] as const)
          expect(parts.reduce((n, part) => n + part[key], 0)).toBe(sum[key])
        if (scenario.id === 'busy') expect(sum.inUse).toBe(sum.bookable)
        if (scenario.id === 'fire') expect(sum.people).toBe(0)
      }
    expect(simulatedPreview(stats, 'look=stacked&minute=615')).toMatchObject({ bookable: 104, inUse: 79 })
    expect(simulatedPreview(stats, 'scenario=power&look=stacked').offline).toBeGreaterThan(0)
  })
})

describe('Made-up readings', () => {
  it('are the same every time and spread over their range', () => {
    const rolls = main.map(({ storey, key }) => chance('x', storey, key))
    expect(rolls).toEqual(main.map(({ storey, key }) => chance('x', storey, key)))
    expect(Math.min(...rolls)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...rolls)).toBeLessThan(1)
    const mean = rolls.reduce((a, b) => a + b) / rolls.length
    expect(mean).toBeGreaterThan(0.45)
    expect(mean).toBeLessThan(0.55)
    const door = { key: 'a door', outside: true, at: [0, 0] as XY }
    expect(doorReading(door, 600, normal)).toEqual(doorReading(door, 600, normal))
    expect(doorReading(door, 5 * 60, normal).status).toBe('locked')
  })

  it('book rooms people book, never an office, and one thing at a time', () => {
    const rooms = bookableRooms(stats, campus)
    expect(rooms.length).toBeGreaterThan(50)
    expect(rooms.filter(({ name }) => /^office|faculty|staff/i.test(name))).toEqual([])
    for (const room of rooms) {
      const list = bookingsOf(room)
      expect(list.length).toBeGreaterThan(0)
      list.forEach(({ from, to, people }, i) => {
        expect(to).toBeGreaterThan(from)
        expect(people).toBeGreaterThan(0)
        if (i) expect(from).toBeGreaterThanOrEqual(list[i - 1].to)
      })
    }
  })

  it('tell a room in use from one that is free or about to start', () => {
    const list = [{ from: 600, to: 660, what: 'Class', people: 20 }]
    expect(roomReading(list, 600 - SOON - 1).state).toBe('free')
    expect(roomReading(list, 600 - SOON).state).toBe('soon')
    expect(roomReading(list, 600)).toMatchObject({ state: 'busy', now: list[0] })
    expect(roomReading(list, 660)).toEqual({ state: 'free', now: undefined, next: undefined })
  })

  it('keep temperatures indoors, with a few rooms to look at', () => {
    const all = main.map((room) => temperatureOf(room, 12 * 60))
    expect(Math.min(...all)).toBeGreaterThan(12)
    expect(Math.max(...all)).toBeLessThan(30)
    const odd = all.filter((t) => t < 18 || t > 25).length
    expect(odd).toBeGreaterThan(0)
    expect(odd / all.length).toBeLessThan(0.1)
  })

  it('put devices on their own floor and join them to an access point there', () => {
    for (const storey of ['B', '1', '2', '3', '4'] as const) {
      const list = devicesOf(stats, storey, DAY.from, normal)
      expect(new Set(list.map(({ id }) => id)).size).toBe(list.length)
      for (const device of list) {
        expect(device.storey).toBe(storey)
        if (device.via) expect(list.find(({ id }) => id === device.via)?.kind).toBe('access-point')
        if (!device.online) expect(device.via).toBeUndefined()
      }
    }
  })

  it('spread places apart', () => {
    const line = [0, 1, 2, 9, 10].map((x) => ({ at: [x, 0] as [number, number] }))
    expect(spread(line, 2).map(({ at }) => at[0])).toEqual([0, 10])
    expect(spread(line, 9)).toHaveLength(5)
    expect(spread([], 3)).toEqual([])
  })
})

describe('Walks between places', () => {
  it('are the ones the campus statistics measure', () => {
    for (const room of main.filter((_, i) => i % 60 === 0)) {
      const [exit] = stats.nearest(room, 'exit', 'walk', 1) ?? []
      if (!exit) continue
      const walk = stats.walk(room, exit.place, 'walk')!
      expect(walk.metres).toBeCloseTo(exit.metres, 3)
      expect(walk.seconds).toBeCloseTo(exit.seconds, 3)
    }
  })

  it('follow a track from its start, stop in the rooms and come back', () => {
    const track = roundOf(stats, 'someone', ['1', '2'], 5)!
    expect(track.stops).toHaveLength(6)
    const [first, last] = [whereAt(track, 0), whereAt(track, track.seconds)]
    expect(Math.hypot(first.at[0] - last.at[0], first.at[1] - last.at[1])).toBeLessThan(6)
    for (const { place, from, to } of track.stops) expect(whereAt(track, (from + to) / 2).stop).toBe(place)
    expect(visitedBy(track, 0)).toEqual([])
    expect(visitedBy(track, track.seconds)).toHaveLength(6)
    // Nobody jumps: a second is never more than a few metres on one floor.
    let before = first
    for (let t = 1; t < track.seconds; t++) {
      const now = whereAt(track, t)
      if (now.storey === before.storey)
        expect(Math.hypot(now.at[0] - before.at[0], now.at[1] - before.at[1]), String(t)).toBeLessThan(4)
      before = now
    }
  })

  it('draw only the way walked between two moments', () => {
    const [from, to] = [main.find(({ storey }) => storey === '1')!, stats.targets('exit')[0]]
    const walk = stats.walk(from, to, 'walk') ?? stats.nearest(from, 'exit', 'walk', 1)![0]
    const track = trackOf(from, [{ walk, to, stay: 0 }])
    const long = (lines: ReturnType<typeof trailOf>) =>
      lines
        .flatMap(({ points }) => points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1])))
        .reduce((a, b) => a + b, 0)
    const half = track.seconds / 2
    const whole = long(trailOf(track, 0, track.seconds))
    expect(long(trailOf(track, 0, half)) + long(trailOf(track, half, track.seconds))).toBeCloseTo(whole, 3)
    expect(trailOf(track, 0, 0)).toEqual([])
  })

  it('visit every work order once, the urgent ones first when asked', () => {
    const jobs = workOrders(stats, campus, normal)
    const start = stats.targets('lift').find(({ storey }) => venueOf(storey) === 'main')!
    const short = planRound(stats, start, jobs, 'walk')
    expect(short.missed).toEqual([])
    expect(new Set(short.stops.map(({ item }) => item.id)).size).toBe(jobs.length)
    const rank = ({ priority }: (typeof jobs)[number]) => priorities.indexOf(priority)
    const ranks = planRound(stats, start, jobs, 'walk', rank).stops.map(({ item }) => rank(item))
    expect(ranks).toEqual([...ranks].sort())
  })

  it('leave out what no walk reaches and still visit the rest', () => {
    const [a, b, c] = main
    const walks = { walk: (_: unknown, to: unknown) => (to === b ? undefined : { metres: 1, seconds: 1, line: [] }) }
    const jobs = [a, b, c].map((place, i) => ({ place, rank: i === 1 ? 0 : 1 }))
    const { stops, missed } = planRound(walks as never, a, jobs, 'walk', ({ rank }) => rank)
    expect(missed).toEqual([jobs[1]])
    expect(stops.map(({ item }) => item)).toEqual([jobs[0], jobs[2]])
  })
})

describe('An incident', () => {
  it('meets a line that passes it, also between two corners', () => {
    const incident: Incident = { storey: '1', at: [0, 0], radius: 5 }
    expect(
      meets(incident, [
        [-50, 1],
        [50, 1],
      ]),
    ).toBe(true)
    expect(
      meets(incident, [
        [-50, 6],
        [50, 6],
      ]),
    ).toBe(false)
    expect(meets(incident, [[3, 3]])).toBe(true)
  })

  it('is kept clear of by a way out that is longer than the usual one', () => {
    let blocked = 0
    for (const room of main.filter(({ storey }, i) => storey !== 'B' && i % 90 === 0)) {
      const usual = stats.nearest(room, 'exit', 'walk', 1)?.[0]
      const stretch = usual?.line.find(({ points }) => points.length > 2)
      if (!usual || !stretch) continue
      const [x, z] = stretch.points[Math.floor(stretch.points.length / 2)]
      const incident: Incident = { storey: stretch.storey, at: [x, z], radius: 8 }
      const around = campusStats(withoutIncident(packet, incident))
      const out = waysOut(stats, around, room, incident, 'walk')!
      if (out.inside) continue
      blocked++
      expect(out.usual?.place).toEqual(usual.place)
      for (const way of out.ways) {
        expect(passes(incident, way)).toBe(false)
        expect(way.metres).toBeGreaterThan(usual.metres - 0.01)
      }
    }
    expect(blocked).toBeGreaterThan(2)
  })

  it('leaves the packet it was given as it was, and the network as it is when it is far away', () => {
    const before = JSON.stringify(packet.edges)
    const far = withoutIncident(packet, { storey: '1', at: [9000, 9000], radius: 5 })
    expect(JSON.stringify(packet.edges)).toBe(before)
    expect(far.edges.length).toEqual(packet.edges.length)
    const room = main.find(({ storey }) => storey === '2')!
    expect(campusStats(far).nearest(room, 'exit', 'walk', 1)).toEqual(stats.nearest(room, 'exit', 'walk', 1))
  })

  it('says to leave first when you are in it', () => {
    const room = main.find(({ storey }) => storey === '1')!
    const incident: Incident = { storey: '1', at: room.at, radius: 14 }
    expect(waysOut(stats, stats, room, incident, 'walk')?.inside).toBe(true)
    expect(waysOut(stats, undefined, room, undefined, 'walk')).toMatchObject({ inside: false })
  })
})

describe('The map', () => {
  it('fits the whole building on wide and tall screens', () => {
    for (const view of liveViews)
      for (const [width, height] of [
        [930, 740],
        [390, 600],
      ]) {
        const { pitch, metres } = frameLive(campus, view, width, height)
        expect(pitch).toBe({ '3d': 40, flat: 0, stacked: 66 }[view])
        const long = view === 'stacked' || width > height ? width : height
        // The building is 376 metres long.
        expect(metres * long).toBeGreaterThan(376)
      }
    expect(zoomFor(1, 0)).toBeGreaterThan(zoomFor(2, 0))
  })

  it('finds a marker before the door under it, and nothing out of reach', () => {
    const hits = [
      { x: 10, y: 10, reach: 18, hit: { mark: 'a' } },
      { x: 12, y: 10, reach: 12, hit: { door: 'd' } },
      { x: 60, y: 10, reach: 12, hit: { door: 'e' } },
    ]
    expect(liveHit(hits, { x: 12, y: 10 })).toEqual({ mark: 'a' })
    expect(liveHit(hits, { x: 61, y: 10 })).toEqual({ door: 'e' })
    expect(liveHit(hits, { x: 200, y: 10 })).toBeUndefined()
  })

  it('fills a room with triangles of its own area, and draws the others alike', () => {
    const tiles = unzipSync(read('../../../../scripts/indoor-maps/visitor.zip'), {
      filter: ({ name }) => /^assets\/1-.*\.bin$/.test(name),
    })
    const [tile] = Object.values(tiles)
    const details = readDetails(read('../floor-details-1.bin'), createHash('sha256').update(tile).digest('hex'), [])
    const directory: Campus['directory'] = { count: 0, get: () => undefined, search: () => [], pick: () => undefined }
    const frame = venueFrame('main', fitCampus(original))
    const scene = mainFloorScene(
      '1',
      { ...decodeOpenIndoorDrawing(gunzipSync(tile)), details },
      directory,
      frame,
      false,
      { showRooms: true, framePassages: false },
    )
    const areaOf = (fill: Float32Array) => {
      let sum = 0
      for (let i = 0; i < fill.length; i += 18) {
        const [ax, ay, bx, by, cx, cy] = [0, 1, 6, 7, 12, 13].map((k) => fill[i + k] / frame.metre)
        sum += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2
      }
      return sum
    }
    const id = '05-154'
    const fill = roomFill(scene, new Map([[id, '#ff0000']]))
    expect(fill.length % 18).toBe(0)
    expect([...fill.slice(3, 6)]).toEqual([1, 0, 0])
    const [ring] = scene.rooms.get(id)!.rings
    const wanted = Math.abs(
      ring.reduce((sum, [x, y], i) => {
        const [u, v] = ring[(i + 1) % ring.length]
        return sum + ((x - ring[0][0]) * (v - ring[0][1]) - (u - ring[0][0]) * (y - ring[0][1])) / frame.metre ** 2
      }, 0) / 2,
    )
    expect(areaOf(fill) / wanted).toBeGreaterThan(0.9)
    expect(areaOf(fill) / wanted).toBeLessThan(1.1)
    const uses = (colours: Uint8Array) => {
      const wanted = new Set<string>([drawingColours.rooms.teaching, drawingColours.rooms.office])
      let count = 0
      for (let i = 0; i < colours.length; i += 3)
        if (wanted.has('#' + Buffer.from(colours.subarray(i, i + 3)).toString('hex'))) count++
      return count
    }
    const before = uses(scene.colours)
    expect(before).toBeGreaterThan(100)
    expect(uses(plainRooms(scene, false).colours)).toBe(0)
    const night = { ...scene, colours: floorColours(scene.colours, true) }
    const kinds = ({ colours }: { colours: Uint8Array }) =>
      new Set(Array.from({ length: colours.length / 3 }, (_, i) => colours.subarray(3 * i, 3 * i + 3).join()))
    expect(kinds(plainRooms(night, true)).size).toBe(kinds(plainRooms(scene, false)).size)
    // The heatmap covers hallways and rooms, and only them.
    const heat = heatFill(
      plainRooms(scene, false),
      [{ at: [0, 0], value: 20 }],
      {
        stops: [
          { value: 20, colour: '#ff0000' },
          { value: 30, colour: '#0000ff' },
        ],
        blend: 'mean',
        reach: 6,
      },
      false,
    )
    expect(areaOf(heat)).toBeGreaterThan(8000)
    expect(areaOf(heat)).toBeLessThan(167 * 376)
    expect([...heat.slice(3, 6)]).toEqual([1, 0, 0])
    // The campus map keeps its own drawing.
    expect(uses(scene.colours)).toBe(before)
  }, 30000)
})

describe('A floor on its own', () => {
  const frame = venueFrame('main', fitCampus(original))
  const tiles = unzipSync(read('../../../../scripts/indoor-maps/visitor.zip'), {
    filter: ({ name }) => /^assets\/[1234]-.*\.bin$/.test(name),
  })
  const floorOf = (floor: '1' | '2' | '3' | '4') => {
    const tile = Object.entries(tiles).find(([name]) => name.startsWith(`assets/${floor}-`))![1]
    const digest = createHash('sha256').update(tile).digest('hex')
    const details = readDetails(read(`../floor-details-${floor}.bin`), digest, [])
    return { ...decodeOpenIndoorDrawing(gunzipSync(tile)), details }
  }
  const directory: Campus['directory'] = { count: 0, get: () => undefined, search: () => [], pick: () => undefined }
  const sceneOf = (floor: '1' | '2' | '3' | '4', drawing: ReturnType<typeof floorOf>) =>
    mainFloorScene(floor, drawing, directory, frame, false, { showRooms: true, framePassages: false })

  /** Corners of stairs on the Library's part of a floor. */
  function stairsOfLibrary({ positions, colours, indices, depth = 0, plain }: ReturnType<typeof sceneOf>) {
    const ring = (
      [
        [28, -44],
        [82, -44],
        [82, 27],
        [28, 27],
      ] as XY[]
    ).map(([x, z]) => frame.put(x, z, 0))
    let count = 0
    for (const i of indices.subarray(depth, plain)) {
      const stair = codeAt(colours, 3 * i) === parseInt(drawingColours.stairs.slice(1), 16)
      if (stair && isInside([positions[3 * i], positions[3 * i + 1]], ring)) count++
    }
    expect(count).toBeGreaterThan(0)
    return count
  }

  it('has its rooms and not the roofs, skylights and railings beside it', () => {
    for (const floor of ['2', '3', '4'] as const) {
      const whole = sceneOf(floor, floorOf(floor))
      const own = floorsOnly(whole, false)
      const drawnAt = (scene: typeof whole, [x, z]: XY) => {
        const [px, py] = frame.put(x, z, 0)
        let near = 0
        for (let i = scene.depth ?? 0; i < scene.plain; i++) {
          const v = 3 * scene.indices[i]
          if (Math.hypot(scene.positions[v] - px, scene.positions[v + 1] - py) < 3 * frame.metre) near++
        }
        return near
      }
      // The glass roof over the walk to the Library, and a skylight by the Winter Garden.
      for (const place of [
        [17, 20],
        [18.6, 92.2],
      ] as XY[]) {
        expect(drawnAt(whole, place), floor).toBeGreaterThan(0)
        expect(drawnAt(own, place), floor).toBe(0)
      }
      // The stair up through the void of the Library is a part of its floor.
      if (floor === '3') expect(stairsOfLibrary(own)).toBe(stairsOfLibrary(whole))
      const lost = own.labels.filter(({ at }) => !isOver(own, at[0], at[1])).map(({ id }) => id)
      expect(lost, floor).toEqual([])
      expect(own.common % 3 || own.plain % 3 || own.indices.length % 3).toBe(0)
      expect(own.indices.length / whole.indices.length).toBeGreaterThan(0.85)
      // At night its hallways have other colours and it is the same floor.
      const night = floorsOnly({ ...whole, colours: floorColours(whole.colours, true) }, true)
      expect(night.indices).toEqual(own.indices)
    }
  }, 60000)

  it('stands its doors on the floor that is there, not on the floor drawing\u2019s zero', () => {
    const drawing = floorOf('1')
    const scene = sceneOf('1', drawing)
    const doorways = mainDoorways(drawing, fallbackGround.base - storeyElevation('1'))
    // Most of Floor 1 is a metre above its drawing's zero.
    expect(doorways.filter(({ sill }) => Math.abs(sill - 1) < 0.1).length / doorways.length).toBeGreaterThan(0.5)
    const doorway = doorways.find(({ sill }) => Math.abs(sill - 1) < 0.1)!
    const heights = (open: boolean) => {
      const panel = doorPanels(scene, [{ id: 'a', storey: '1', at: [0, 0], doorway, open, colour: '#ff0000' }])
      const up = Array.from({ length: panel.length / 6 }, (_, i) => panel[6 * i + 2] / frame.metre)
      return [Math.min(...up), Math.max(...up)].map((v) => v - storeyElevation('1') - doorway.sill)
    }
    expect(heights(false)[0]).toBeCloseTo(0, 2)
    expect(heights(false)[1]).toBeGreaterThan(0.6)
    expect(heights(true)[1]).toBeLessThan(0.1)
  }, 30000)

  it('has one door in a doorway and none where the drawing has no doorway', () => {
    const doorway: Doorway = {
      line: [
        [0, 0],
        [1, 0],
      ],
      sill: 1,
    }
    const spot = (key: string, kind: DoorSpot['kind'], at: XY, floor: DoorSpot['floor'] = '1'): DoorSpot => ({
      key,
      kind,
      at,
      floor,
      label: key,
      name: key,
      place: { room: key },
    })
    const spots = [
      spot('entrance', 'entrance', [40, 0]),
      spot('inside', 'inside', [0.5, 0.2]),
      spot('its room', 'room', [0.5, 0.5]),
      spot('a bay in the open', 'room', [20, 0]),
      spot('on a floor not read', 'inside', [0.5, 0.2], '2'),
    ]
    const doors = doorsOf(spots, new Map([['1', [doorway]]]))
    expect(doors.map(({ key }) => key)).toEqual(['entrance', 'inside'])
    expect(doors[1].doorway).toBe(doorway)
  })
})

describe('Scenarios', () => {
  it('are in a building and at the same place every time', () => {
    for (const building of buildings)
      for (const id of ['fire', 'power', 'cold', 'forced'] as const) {
        const one = story(id, building)
        expect(building.floors, building.id + id).toContain(one.place?.storey)
        expect(one).toEqual(story(id, building))
      }
    expect(normal.place).toBeUndefined()
  })

  it('empty the building for a fire and let people back', () => {
    const fire = story('fire')
    for (const room of bookableRooms(stats, campus)) {
      const list = bookingsOf(room)
      const reading = roomReading(list, 800, fire)
      expect(reading.state).toBe('free')
      expect(reading.now).toBeUndefined()
      expect(roomReading(list, 900, fire)).toEqual(roomReading(list, 900))
    }
    for (const day of officesIn(stats, campus)) expect(officeState(day, 800, fire)).toBe('out')
    const shut = { key: 'inside', outside: false, at: [0, 0] as XY }
    expect(doorReading(shut, 800, fire).status).toBe('closed')
    expect(crowdAt('c', 795, true, true, false)).toBeGreaterThan(0)
    expect(crowdAt('c', 810, true, false, false)).toBe(0)
  })

  it('cool only the rooms near a stopped pump, and warm them again', () => {
    const cold = story('cold')
    const [close, far] = [main.filter((r) => near(cold, r)), main.filter((r) => !near(cold, r))]
    const drop = (room: (typeof main)[number], at: number) => temperatureOf(room, at) - temperatureOf(room, at, 0, cold)
    expect(close.length).toBeGreaterThan(20)
    for (const room of close) {
      expect(drop(room, 420)).toBe(0)
      expect(drop(room, 840)).toBeGreaterThan(7)
      expect(drop(room, 1300)).toBeLessThan(1)
    }
    for (const room of far) expect(drop(room, 840)).toBe(0)
  })

  it('take the power from devices near by, and give it back', () => {
    const power = story('power')
    const { place } = power
    const off = (at: number) => devicesOf(stats, place!.storey, at, power).filter((d) => !d.online).length
    expect(off(700)).toBeGreaterThan(off(600))
    expect(off(760)).toBe(off(600))
  })

  it('open one outside door while the rest are locked', () => {
    const forced = story('forced')
    const doors = stats
      .targets('exit')
      .map(
        ({ storey, at }, i): LiveDoorPlace => ({ key: 'exit' + i, label: 'Entrance ' + i, storey, at, outside: true }),
      )
    const key = forcedDoor(doors, forced)!
    const open = doors.filter((door) => doorReading(door, 1300, forced, key).status === 'open')
    expect(open.map((door) => door.key)).toEqual([key])
    expect(doorReading(open[0], 1315, forced, key).status).toBe('locked')
    expect(forcedDoor(doors, normal)).toBeUndefined()
    // The feed says what the map shows, once.
    const night = feedOf(stats, campus, doors, forced).filter(({ time }) => during(forced, time))
    expect(night.filter(({ what }) => what === 'Door forced open')).toHaveLength(1)
    expect(night.filter(({ kind }) => kind === 'lock')).toEqual([])
  })

  it('fill every booked room on a full day', () => {
    for (const room of bookableRooms(stats, campus)) expect(roomReading(bookingsOf(room, true), 485).state).toBe('busy')
  })
})

describe('The day in messages', () => {
  it('is the latest first, in the building, and has something from each kind', () => {
    const doors = main
      .slice(0, 40)
      .map(({ storey, key, at }): LiveDoorPlace => ({ key, label: 'Door ' + key, storey, at, outside: true }))
    const events = feedOf(stats, campus, doors, story('power'))
    expect(new Set(events.map(({ id }) => id)).size).toBe(events.length)
    expect(new Set(events.map(({ kind }) => kind))).toEqual(new Set(['lock', 'sensor', 'people', 'alarm']))
    events.slice(1).forEach(({ time }, i) => expect(time).toBeLessThanOrEqual(events[i].time))
    for (const { storey } of events) expect(campus.floors).toContain(storey)
  })
})

describe('Offices', () => {
  it('have numbered people, each somewhere in the day', () => {
    const offices = officesIn(stats, campus)
    expect(offices.length).toBeGreaterThan(300)
    // Nobody here can be read as whoever has the room.
    for (const { person } of offices) expect(person).toMatch(/^Person \d{3}$/)
    const states = offices.map((day) => officeState(day, 11 * 60, normal))
    expect(new Set(states)).toEqual(new Set(['in', 'meeting', 'out']))
    for (const day of offices) expect(officeState(day, 6 * 60, normal)).toBe('out')
  })
})

describe('Cameras', () => {
  it('look along a hallway of every floor that has walks', () => {
    for (const storey of ['1', '2', '3', '4', '14-1', '14-2', '11-1'] as const) {
      const cameras = camerasOf(stats, storey)
      expect(cameras.length, storey).toBeGreaterThan(0)
      for (const { sight } of cameras)
        expect(Math.hypot(sight.to[0] - sight.from[0], sight.to[1] - sight.from[1])).toBeGreaterThanOrEqual(7)
    }
  })

  it('take the longest straight stretch of a walk', () => {
    const walk = [
      [0, 0],
      [3, 0],
      [3, 8],
      [3, 20],
      [9, 20],
    ]
    expect(sightOf(walk)).toEqual({ from: [3, 0], to: [3, 20] })
    expect(
      sightOf([
        [0, 0],
        [3, 0],
      ]),
    ).toBeUndefined()
  })

  it('show people walking in the hallway, all one way when they leave', () => {
    const sight = { from: [0, 0] as XY, to: [30, 0] as XY }
    for (const seconds of [0, 7.3, 100]) {
      const walkers = walkersIn('c', sight, 6, seconds)
      expect(walkers).toHaveLength(6)
      for (const { x, z } of walkers) {
        expect(x).toBeGreaterThan(2.9)
        expect(x).toBeLessThan(30.1)
        expect(Math.abs(z)).toBeLessThan(0.7)
      }
    }
    const ways = walkersIn('c', sight, 6, 20, { leaving: true }).map(({ way }) => way)
    expect(new Set(ways).size).toBe(1)
  })

  it('have one in front of each event', () => {
    const forced = story('forced')
    const list = devicesOf(stats, forced.place!.storey, 1300, forced)
    expect(witness(list, forced)).toMatchObject({ kind: 'camera', online: true })
    expect(witness(list, normal)).toBeUndefined()
  })
})

describe('Made-up safety equipment', () => {
  it('is apart, on its own floor, and in every building', () => {
    for (const building of [campus, sport, lab])
      for (const storey of building.floors.filter((floor) => floor !== 'B')) {
        const kit = kitOf(stats, storey).filter(({ kind }) => kind === 'extinguisher')
        expect(kitOf(stats, storey).length, storey).toBeGreaterThan(0)
        kit.forEach((a, i) => {
          expect(a.storey).toBe(storey)
          for (const b of kit.slice(i + 1)) expect(Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1])).toBeGreaterThan(22)
        })
      }
  })
})

describe('A heatmap', () => {
  it('has a reading at its own place and the mean far away', () => {
    const samples = [
      { at: [0, 0], value: 16 },
      { at: [60, 0], value: 24 },
    ]
    const mean = heatField(samples, { blend: 'mean', reach: 6 })
    expect(mean(0, 0)).toBeCloseTo(16, 0)
    expect(mean(60, 0)).toBeCloseTo(24, 0)
    expect(mean(30, 0)).toBeCloseTo(20, 0)
    const sum = heatField([...samples, { at: [0, 0], value: 10 }], { blend: 'sum', reach: 6 })
    expect(sum(0, 0)).toBeGreaterThan(24)
    expect(sum(30, 15)).toBeLessThan(1)
  })

  it('runs between its colours and stops at the ends', () => {
    const colour = heatColour([
      { value: 0, colour: '#000000' },
      { value: 10, colour: '#ffffff' },
    ])
    expect(colour(-5)).toEqual([0, 0, 0])
    expect(colour(5)).toEqual([0.5, 0.5, 0.5])
    expect(colour(50)).toEqual([1, 1, 1])
  })
})

describe('A room on the map', () => {
  const [named, other] = main
  const unnumbered = { ...named, number: undefined }
  const press = (room?: string) => ({ room, point: { storey: named.storey, at: named.at } })
  it('is pressed by the name the drawing has for it, and never by a hallway', () => {
    expect(pressedOn(press(named.number ?? named.key), named)).toBe(true)
    expect(pressedOn(press(other.number ?? other.key), named)).toBe(false)
    expect(pressedOn(press(), unnumbered)).toBe(false)
    expect(pressedOn(press(unnumbered.key), unnumbered)).toBe(true)
    expect(pressedOn({ mark: 'a' }, named)).toBe(false)
  })
  it('is filled by the same name', () => {
    expect(fillsOf([[unnumbered, '#123456']]).get(named.storey)).toEqual(new Map([[named.key, '#123456']]))
  })
})
