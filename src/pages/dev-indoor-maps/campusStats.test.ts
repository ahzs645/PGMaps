import { readFileSync } from 'node:fs'
import { gunzipSync, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import type { Destination, Journey, Request } from './campusJourney'
import { checkRules } from './campusRules'
import { campusStats, readCampusStats, type StatsPacket } from './campusStats'
import type { Nearest, StatPlace, StatProfile } from './campusStatsTypes'
import { entranceCandidates, entranceDescent, entranceThreshold } from './entrances'
import entrances from './entrances.json'
import { facilityJourney } from './facilityRoutes'
import linkEdits from './link-edits.json'
import { lowerHalls } from './lowerFloors'
import { lowerJourney } from './lowerJourney'
import { patchWorker, readGraph } from './routeGraph'
import { ruledGraph } from './ruledRoute'
import { createWalking } from './walking'

const read = (path: string) => readFileSync(new URL(path, import.meta.url))
const bytes = read('./campus-stats.bin')
const packet: StatsPacket = JSON.parse(new TextDecoder().decode(gunzipSync(bytes)))
const manifest = { revision: entrances.graph, outline: entrances.outline }
const stats = readCampusStats(bytes, manifest)
const profiles: StatProfile[] = ['walk', 'nosteps']

// The visitor's own route worker, as packaged, asked with the page's settings.
type Path = { metres: number; changes: { kind: string; uncertain: boolean }[] }
type Answer = { path?: Path; error?: string }
const [worker] = Object.values(
  unzipSync(read('../../../scripts/indoor-maps/visitor.zip'), {
    filter: ({ name }) => /^assets\/route\.worker-.*\.js$/.test(name),
  }),
)
const source = new TextDecoder().decode(worker)
let listen: (event: { data: unknown }) => void = () => {}
let answer: Answer = {}
// With the links the page adds to that network, as its own directions ask it.
const { rules } = checkRules({ links: linkEdits, doors: { version: 1, doors: [] }, areas: { version: 1, areas: [] } })
const graph = readGraph(source)
const { patch } = ruledGraph(graph, rules, new Date()).question('shut')
new Function('globalThis', patchWorker(source, graph, patch))({
  addEventListener: (_: string, listener: typeof listen) => (listen = listener),
  postMessage: (data: Answer) => (answer = data),
})
function directions(from: string, to: string, mode: StatProfile) {
  listen({ data: { from, to, mode, closed: [], avoidSills: false } })
  return answer.path
}

const outdoors = createWalking(
  JSON.parse(read('./trails.json').toString()),
  JSON.parse(read('./campus-paths.json').toString()),
  JSON.parse(read('./approaches.json').toString()),
)

// Words in the names of rooms and places, each read by a person.
const roomWords = `
  academic acids acquisitions active admin advanced agora aid all ama analytical and anthropology applied
  archaeology archives area areas art artificial atrium autoclave av avian bases bio biology board bookstore
  breakout building cardio carrels cashiers caterer central centre chamber chance change chaplaincy charles chem
  chemical chemistry circuit classroom club coffee cognition cold collection collections common commons
  communication comp compact compressed computer computing conference confirmed confocal containment control copy
  counselling counsellor court courtyard culture demo design desk digitizing dining dirty dish dispensing display
  distributed diswashing drums dry east ecology electron elevator embodied end engineering enhanced entrance env
  environmental equip equipment event events exam excellence extruder facilities field file filing first fish
  flammable food for forestry freezer front future gallery gas gasses gees gender general genetics genome geoffrey
  gis glass go goods grab'n grad greenhouse group growth gss gym gymnasium hall hazardous herbarium high house hub
  hydrology imaging in instrument intelligence isolation jdc kit kitchen kitchenette kits lab laboratory landing
  landscape large learning lecture library lift lobby lounge lower lunch mail mailroom material materials
  mathmatical mccaffray media medical medicine meeting men's meteorological micro microscopy mpl multi multipurpose
  nals nation network north northern not nucleus nurse observation office offices open ot parallel pbl performance
  photocopy phys physics physiotherapy pick plaza plinth plus practice practitioner prep pride print process
  processing project projection pt purpose qal quiet radio reading ready receiving reception recycling ref repair
  research reserves respite ro robotics room rooms rotunda saftey sci seating sectionalizing security sediment
  seminar senate sensor service services shared side signout sim smudge soil soils solvents space spill sport
  squash stack staff stair stairs sterile storage stores street student studio study support syndicate table tank
  teach teaching tech technical technician tele tempo testing texk theatre ticket tiered tissue track training
  tutor uav undergrad university up wait waiting walk wash washing washroom waste water weight weights weller west
  wet wildlife women's womens work working workout workshop workspace workstation
`

/** Even-odd across the rings, in metres. */
function holds(rings: number[][], x: number, z: number) {
  let inside = false
  for (const ring of rings)
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2)
      if (
        ring[i + 1] > z !== ring[j + 1] > z &&
        x < ring[i] + ((z - ring[i + 1]) * (ring[j] - ring[i])) / (ring[j + 1] - ring[i + 1])
      )
        inside = !inside
  return inside
}
const inMain = (place: StatPlace) => place.key.startsWith('rm-')
const rooms = [...stats.rooms, ...stats.others].filter(inMain)
const sample = rooms.filter((_, i) => i % 40 === 0)
const room = (number: string) => {
  const found = [...stats.rooms, ...stats.others].find((r) => r.number === number)
  if (!found) throw Error('Missing room ' + number)
  return found
}
const drawn = ({ line }: Pick<Nearest, 'line'>) =>
  line.reduce(
    (sum, { points }) =>
      sum + points.slice(1).reduce((all, [x, z], i) => all + Math.hypot(x - points[i][0], z - points[i][1]), 0),
    0,
  )

// The packaged worker takes about a millisecond a question, and more on a busy machine.
const slow = { timeout: 30_000 }

describe('walking statistics', () => {
  it('refuses a packet made for another graph or drawing', () => {
    expect(() => readCampusStats(bytes, { ...manifest, revision: 'other' })).toThrow('do not match')
    expect(() => readCampusStats(bytes, { ...manifest, outline: 'other' })).toThrow('do not match')
  })

  it.each(profiles)('gives the distances of the directions, and reaches the same places: %s', slow, (profile) => {
    let compared = 0
    for (const kind of ['washroom', 'lift', 'stairs'] as const) {
      const targets = stats.targets(kind).filter(inMain)
      for (const from of sample) {
        const found = new Map(stats.nearest(from, kind, profile, 999)?.map((n) => [n.place.key, n.metres]))
        for (const to of targets.filter((t, i) => t.key !== from.key && i % 4 === 0)) {
          const path = directions(from.key, to.key, profile)
          const trip = `${from.number} to ${to.number}`
          const metres = found.get(to.key)
          // One the directions reach only by an unconfirmed lift is left out where another needs none.
          if (!path || metres === undefined) expect(!path || path.changes.some((c) => c.uncertain), trip).toBe(true)
          else expect(Math.abs(metres - path.metres), trip).toBeLessThan(0.02)
          if (!path) expect(metres, trip).toBeUndefined()
          compared++
        }
      }
    }
    expect(compared).toBeGreaterThan(500)
  })

  it.each(profiles)('gives the same first two choices for a room as for its point on the map: %s', (profile) => {
    for (const kind of ['washroom', 'exit'] as const) {
      const field = stats.field(kind, profile)
      for (const from of [...sample, ...stats.rooms.filter((r) => !inMain(r))]) {
        const row = field.find((r) => r.room === from)
        if (!row) continue
        const [nearest, next] = stats.nearest(from, kind, profile, 2) ?? []
        expect(nearest?.place, from.number).toBe(row.nearest)
        expect(nearest?.metres, from.number).toBe(row.metres)
        expect([nearest?.floors, nearest?.lifts]).toEqual([row.floors, row.lifts])
        if (nearest) expect(nearest.seconds).toBeCloseTo(row.seconds!, 6)
        expect(row.next?.place, from.number).toBe(next?.place)
        if (next) {
          expect(row.next?.place).not.toBe(row.nearest)
          expect(row.next?.seconds).toBeCloseTo(next.seconds, 6)
          expect([row.next?.metres, row.next?.floors, row.next?.lifts]).toEqual([next.metres, next.floors, next.lifts])
        }
      }
    }
  })

  it('knows a washroom checked by hand', () => {
    // 08-155 to the all-gender washroom two doors along the Floor 1 hallway: 7.9 + 1.2 + 2.4 + 3.7 + 2.5 + 2.0 + 0.7 m.
    const [first, second] = stats.nearest(room('08-155'), 'washroom', 'walk', 2)!
    expect([first.place.number, second.place.number, first.floors]).toEqual(['08-157', '08-158', 0])
    expect(first.metres).toBeCloseTo(20.13, 2)
    expect(first.seconds).toBeCloseTo(20.13 / 1.2, 1)
    expect(first.line.map((l) => l.storey)).toEqual(['1'])
  })

  it('never uses stairs without steps, so no walk there is shorter', () => {
    for (const from of sample) {
      const walk = new Map(stats.nearest(from, 'exit', 'walk', 99)?.map((n) => [n.place.key, n.metres]))
      for (const { place, metres } of stats.nearest(from, 'exit', 'nosteps', 99) ?? [])
        expect(metres, `${from.number} to ${place.number}`).toBeGreaterThanOrEqual(walk.get(place.key)!)
    }
    // 07-276 is down a flight from the hallway.
    const foyer = room('07-216')
    const ways = profiles.map((p) => stats.nearest(foyer, 'exit', p, 99)!.map((n) => n.place.number))
    expect(ways.map((list) => list.includes('07-276'))).toEqual([true, false])
    // Nor can a person set out up that flight.
    const [foot] = stats.targets('exit').filter((e) => e.number === '07-276')
    expect(profiles.map((p) => stats.nearest(foot, 'washroom', p)?.length)).toEqual([3, 0])
    // The laboratory's levels are joined by stairs only.
    const upstairs = stats.rooms.filter((r) => r.storey === '11-2')
    expect(upstairs.length).toBeGreaterThan(0)
    for (const from of upstairs) {
      expect(stats.nearest(from, 'exit', 'walk')).not.toHaveLength(0)
      expect(stats.nearest(from, 'exit', 'nosteps')).toHaveLength(0)
    }
  })

  it.each(profiles)('is as far there as back: %s', (profile) => {
    const doors = stats.targets('exit').filter(inMain)
    // Between two confirmed places. Each search leaves out what only an unconfirmed lift reaches.
    const lifts = stats.targets('lift').filter(inMain)
    let compared = 0
    for (const door of doors)
      for (const { place, metres } of stats.nearest(door, 'lift', profile, 99) ?? []) {
        if (!lifts.includes(place)) continue
        const back = stats.nearest(place, 'exit', profile, 99)!.find((n) => n.place === door)
        expect(back?.metres, `${door.number} and ${place.name}`).toBeCloseTo(metres, 2)
        compared++
      }
    expect(compared).toBeGreaterThan(20)
  })

  it('draws the walk it measures, and none shorter than the straight line', () => {
    for (const from of sample)
      for (const found of stats.nearest(from, 'washroom', 'walk', 5) ?? []) {
        if (found.floors) continue
        const [first, last] = [found.line[0]?.points[0], found.line.at(-1)?.points.at(-1)]
        if (!first || !last) continue
        const straight = Math.hypot(first[0] - last[0], first[1] - last[1])
        expect(found.metres, `${from.number} to ${found.place.number}`).toBeGreaterThanOrEqual(straight - 0.02)
        // The network's lengths come from the plans, so a drawn line differs by a little.
        expect(Math.abs(drawn(found) - found.metres)).toBeLessThan(0.25 + found.metres * 0.02)
      }
  })

  it('ends a way out at the outer side of its door, as the directions do', () => {
    const doors = entranceCandidates(outdoors).map((door) => {
      const line = entranceThreshold(door)!.points
      const sill = line.slice(1).reduce((sum, [x, z], i) => sum + Math.hypot(x - line[i][0], z - line[i][1]), 0)
      const stairs = entranceDescent(door).reduce((sum, { metres }) => sum + metres, 0)
      return { number: door.descent ? door.room : (door.indoorRoom ?? door.room), metres: sill + stairs }
    })
    for (const from of sample)
      for (const { place, metres, line } of stats.nearest(from, 'exit', 'walk', 99) ?? []) {
        const path = inMain(place) && directions(from.key, place.key, 'walk')
        if (!path) continue
        // The closer of the two doors at 07-217.
        const beyond = Math.min(...doors.filter((d) => d.number === place.number).map((d) => d.metres))
        expect(Math.abs(metres - path.metres - beyond), `${from.number} to ${place.number}`).toBeLessThan(0.02)
        expect(line.at(-1)!.points.at(-1)!.slice(0, 2)).toEqual(place.at.map((v) => expect.closeTo(v, 2)))
      }
    const far = doors.filter((d) => d.metres > 10).map((d) => d.number)
    expect(far).toEqual(expect.arrayContaining(['07-302', '09-201', '09-260']))
  })

  it('counts every door joined to the paths, and no emergency exit', () => {
    const doors = new Set(entranceCandidates(outdoors).map((c) => c.indoorRoom ?? c.room))
    const exits = stats.targets('exit')
    expect(doors.size).toBeGreaterThan(20)
    const numbers = new Set(exits.map((e) => e.number))
    for (const { room: number, indoorRoom, descent } of entranceCandidates(outdoors))
      expect(numbers.has(descent ? number : (indoorRoom ?? number)), number).toBe(true)
    expect(numbers.has('07-211')).toBe(false)
    expect(exits.filter((e) => /emergency|fire/i.test(e.name))).toEqual([])
    expect(new Set(exits.map((e) => e.building)).has('14')).toBe(true)
    expect(new Set(exits.map((e) => e.key)).size).toBe(exits.length)
  })
})

describe('the closest place', () => {
  it('ranks a shorter walk that rides a lift second when it takes longer', () => {
    const row = stats.field('exit', 'walk').find((r) => r.room.number === '10-2022')!
    expect([row.nearest?.number, row.next?.place.number]).toEqual(['08-267', '10-1314'])
    expect([row.lifts, row.next?.lifts]).toEqual([0, 1])
    expect(row.next?.metres).toBeLessThan(row.metres!)
    expect(row.next?.seconds).toBeGreaterThan(row.seconds!)
  })

  it('is the quickest to reach, with its distance beside it', () => {
    // A lift to another floor is a shorter walk from 04-155 than the washrooms on its own floor.
    const found = stats.nearest(room('04-155'), 'washroom', 'walk', 99)!
    expect([found[0].place.number, found[0].floors, Math.round(found[0].metres)]).toEqual(['07-164A', 0, 70])
    const shortest = found.reduce((a, b) => (b.metres < a.metres ? b : a))
    expect(shortest.lifts).toBe(1)
    expect(shortest.seconds).toBeGreaterThan(found[0].seconds + 30)
    for (const from of sample) {
      const times = stats.nearest(from, 'exit', 'walk', 99)?.map((n) => n.seconds) ?? []
      expect(times).toEqual([...times].sort((a, b) => a - b))
    }
  })

  it('is never the place a person is already in', () => {
    for (const at of stats.targets('washroom')) {
      const found = stats.nearest(at, 'washroom', 'walk', 99) ?? []
      expect(found.map((n) => n.place)).not.toContain(at)
    }
    const { storey, at } = stats.targets('washroom').find((w) => w.number === '08-157')!
    const inside = stats.nearest({ storey, at: [at[0] + 0.2, at[1] + 0.2] }, 'washroom', 'walk', 1)!
    expect(inside[0].place.number).toBe('08-158')
  })

  it('takes an unconfirmed lift only where nothing else is reached, and says so', () => {
    const options = stats.field('exit', 'walk').find((r) => r.room.number === '06-305')!
    expect(options.nearest?.number).toBe('06-388')
    expect(options.next).toBeUndefined()
    for (const number of ['06-305', '06-306', '06-307', '06-342', '06-344']) {
      const [exit] = stats.nearest(room(number), 'exit', 'walk')!
      expect([exit.place.number, exit.lifts, exit.unconfirmedLift, exit.needsLift]).toEqual([
        '06-388',
        0,
        undefined,
        false,
      ])
    }
    expect(stats.furthest('walk', { building: '06' })!.lifts).toBe(0)
    // Without that door the lift is the only way.
    const shut = campusStats({
      ...packet,
      targets: { ...packet.targets, exit: packet.targets.exit.filter((e) => e[1] !== '06-388') },
    })
    const [exit] = shut.nearest(room('06-305'), 'exit', 'walk')!
    // Its landing has been checked, so the lift needs no warning.
    expect([exit.unconfirmedLift, exit.lifts, exit.needsLift]).toEqual([undefined, 1, true])
    const lift = packet.targets.lift.map((t) =>
      t[0] === 'unbc-agora-conference-lift:3'
        ? [...t.slice(0, 2), t[2] + ' · landing not confirmed', ...t.slice(3)]
        : t,
    ) as StatsPacket['targets']['lift']
    const doubted = campusStats({
      ...packet,
      targets: { ...packet.targets, lift, exit: packet.targets.exit.filter((e) => e[1] !== '06-388') },
    })
    expect(doubted.nearest(room('06-305'), 'exit', 'walk')![0].unconfirmedLift).toBe(true)
    const row = doubted.field('exit', 'walk').find((r) => r.room.number === '06-305')!
    expect([row.metres, row.unconfirmedLift, row.needsLift]).toEqual([exit.metres, true, true])
    const next = doubted.nearest(row.room, 'exit', 'walk')![1]
    expect(row.next).toMatchObject({ place: next.place, metres: next.metres, unconfirmedLift: true })
  })

  it('counts lifts apart from the floors they pass, and says which ways out need one', () => {
    const { floors, lifts } = stats.furthest('walk')!
    expect([floors, lifts]).toEqual([5, 2])
    let needed = 0
    for (const from of sample)
      for (const found of stats.nearest(from, 'exit', 'walk', 99) ?? []) {
        const path = inMain(found.place) && directions(from.key, found.place.key, 'walk')
        if (path) expect(found.lifts).toBe(path.changes.filter((c) => c.kind === 'elevator').length)
        // A walk without a lift proves that none is needed.
        if (!found.lifts) expect(found.needsLift).toBe(false)
        needed += Number(found.needsLift)
      }
    expect(needed).toBeGreaterThan(20)
    const upstairs = stats.field('exit', 'walk').find((r) => r.room.number === '03-3043')!
    expect([upstairs.needsLift, upstairs.lifts]).toEqual([true, 1])
  })

  it('marks the stairs the directions use', () => {
    const numbers = (used: boolean) =>
      stats.targets('stairs').flatMap((t) => (inMain(t) && t.inDirections === used ? [t.number] : []))
    expect(numbers(true).sort()).toEqual(['03-S201', '03-S301', '04-S103', '04-S203'])
    expect(numbers(false)).toHaveLength(64)
  })
})

describe('what the packet names', () => {
  const rows = [...packet.rooms, ...packet.others, ...Object.values(packet.targets).flat()]

  it('leaves storage and plant out of the figures, but answers from them', () => {
    const stores = /storage|\bstores\b|spill|radio active|solvent|freezer|recycling|equipment room/i
    expect(stats.rooms.filter((r) => stores.test(r.name)).map((r) => r.name)).toEqual([])
    expect(stats.others.length).toBeGreaterThan(60)
    const counted = new Set(stats.field('washroom', 'walk').map((r) => r.room.key))
    expect(stats.others.filter((r) => counted.has(r.key))).toEqual([])
    expect(stats.others.filter((r) => stats.nearest(r, 'washroom', 'walk')?.length).length).toBeGreaterThan(60)
  })

  it('holds no personal name: every word is one read and listed here', () => {
    // The directory gives some rooms a person's name. Read a new word before adding it.
    const words = new Set(roomWords.split(/\s+/))
    const strange = rows.flatMap(([, number, name]) =>
      name
        .toLowerCase()
        .split(/[^a-z']+/)
        .some((word) => word.length > 1 && !words.has(word))
        ? [number]
        : [],
    )
    expect(strange).toEqual([])
    expect(rows.find(([, number]) => number === '04-312')![2]).toBe('Room')
  })
})

describe('walks from a point', () => {
  it('leaves a room by its own door, not through the wall beside it', () => {
    // Another hallway passes closer to this office than its own door, behind its wall.
    const { storey, at } = room('03-2011')
    const [centre] = stats.nearest({ storey, at }, 'washroom', 'walk', 1)!
    const [moved] = stats.nearest({ storey, at: [at[0] + 0.4, at[1] + 0.3] }, 'washroom', 'walk', 1)!
    expect(moved.place).toBe(centre.place)
    const [start, , door] = moved.line[0].points
    expect(start.slice(0, 2)).toEqual([at[0] + 0.4, at[1] + 0.3].map((v) => expect.closeTo(v, 3)))
    expect(door).toEqual(centre.line[0].points[0])
    expect(moved.metres).toBeCloseTo(
      centre.metres + drawn({ line: [{ storey, points: moved.line[0].points.slice(0, 3) }] }),
      2,
    )
  })

  it('joins the hallway a person stands beside', () => {
    // Halfway along the first stretch of the walk from 08-155, then half a metre to its side.
    const [walk] = stats.nearest(room('08-155'), 'washroom', 'walk', 1)!
    const [a, b] = walk.line[0].points
    const long = Math.hypot(b[0] - a[0], b[1] - a[1])
    const middle: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    const on = stats.nearest({ storey: '1', at: middle }, 'washroom', 'walk', 1)![0]
    expect(on.metres).toBeCloseTo(walk.metres - long / 2, 1)
    const beside: [number, number] = [
      middle[0] - (0.5 * (b[1] - a[1])) / long,
      middle[1] + (0.5 * (b[0] - a[0])) / long,
    ]
    const off = stats.nearest({ storey: '1', at: beside }, 'washroom', 'walk', 1)![0]
    expect(Math.abs(off.metres - on.metres - 0.5)).toBeLessThan(0.1)
  })

  it('has no answer off the floor or behind a wall', () => {
    // Outside the end wall of Building 10, three metres from a hallway.
    expect(stats.nearest({ storey: '4', at: [2.269, -197.364] }, 'washroom', 'walk')).toBeUndefined()
    // Over the courtyards that the hallways of Floor 3 go round.
    for (const at of [
      [10, -163],
      [50, -10],
      [55, 150],
    ] as [number, number][])
      expect(stats.nearest({ storey: '3', at }, 'washroom', 'walk'), at.join()).toBeUndefined()
    expect(stats.nearest({ storey: '1', at: [2000, 2000] }, 'washroom', 'walk')).toBeUndefined()
    expect(stats.nearest({ storey: '1', at: [NaN, 0] }, 'washroom', 'walk')).toBeUndefined()
  })

  it('keeps inside a room on the way to its door', () => {
    const theatre = room('08-166')
    const storey = packet.storeys.indexOf(theatre.storey)
    const shape = packet.areas
      .filter((a) => a[0] === storey)
      .map(([, , rings]) =>
        rings.map((ring) => {
          const last = [0, 0]
          return ring.map((v, i) => (last[i % 2] += v) / 100)
        }),
      )
      .find((rings) => holds(rings, theatre.at[0], theatre.at[1]))!
    let bent = 0
    for (let x = -18; x <= 18; x += 3)
      for (let z = -18; z <= 18; z += 3) {
        const at: [number, number] = [theatre.at[0] + x, theatre.at[1] + z]
        if (!holds(shape, ...at)) continue
        const [first] = stats.nearest({ storey: theatre.storey, at }, 'exit', 'walk', 1)!
        const door = first.line[0].points.findIndex(([u, v]) => !holds(shape, u, v))
        const inside = first.line[0].points.slice(0, door)
        bent += Number(inside.length > 1)
        for (const [i, [u, v]] of inside.entries()) {
          const [a, b] = inside[i + 1] ?? [u, v]
          for (let t = 0; t < 1; t += 0.1) expect(holds(shape, u + (a - u) * t, v + (b - v) * t)).toBe(true)
        }
      }
    expect(bent).toBeGreaterThan(0)
  })

  it('answers across the open halls, and from the change rooms with a door on the aisle', () => {
    const far = stats.nearest({ storey: '14-1', at: [-50, -15] }, 'washroom', 'walk', 1)!
    expect(far[0].place.building).toBe('14')
    const change = stats.nearest({ storey: '14-1', at: [-2.5, -12.6] }, 'exit', 'walk', 1)!
    expect(change[0].place.name).toBe('Northern Sport Centre entrance')
  })

  it('answers from almost every labelled room, a step from its label', slow, () => {
    const missed = stats.rooms.filter(
      ({ storey, at }) => !stats.nearest({ storey, at: [at[0] + 0.35, at[1] + 0.25] }, 'stairs', 'walk', 1),
    )
    expect(missed.length).toBeLessThanOrEqual(6)
  })
})

describe('the other buildings', () => {
  it.each(profiles)('matches the Sport Centre and laboratory directions: %s', (profile) => {
    let compared = 0
    for (const from of stats.rooms.filter((r) => /^1[14]$/.test(r.building)))
      for (const { place, metres } of stats.nearest(from, 'washroom', profile, 99)!) {
        const code = from.building as '14' | '11'
        expect(place.building).toBe(code)
        expect(metres, `${from.key} to ${place.key}`).toBeCloseTo(
          facilityJourney(code, from.key, place.key, profile, false).metres,
          2,
        )
        compared++
      }
    expect(compared).toBeGreaterThan(20)
  })

  it.each(profiles)('matches the directions from the lower corridors: %s', async (profile) => {
    const pick = (number: string) => {
      const [key] = lowerKeys.get(number)!
      return { key, name: number, floor: '1', description: '', local: [0, 0] } as Destination
    }
    const lowerKeys = new Map(
      lowerHalls
        .flatMap((h) => h.transfers)
        .map(({ via }) => [via, listed.filter((p) => p.n === via).map((p) => p.key)]),
    )
    const keyOf = (place: Destination) => ('key' in place ? place.key : '')
    const route = async ({ from, to }: Request) => {
      const path = directions(keyOf(from), keyOf(to), profile)
      if (!path) throw Error('No route')
      return { steps: [], metres: path.metres, warnings: [], show() {} } as Journey
    }
    let compared = 0
    for (const from of stats.rooms.filter((r) => r.key.startsWith('lower-')))
      for (const { place, metres } of stats.nearest(from, 'washroom', profile, 4) ?? []) {
        const ends = [from, place].map(
          ({ key, number, storey, at }) =>
            ({ key, name: number, floor: storey, description: '', local: at }) as Destination,
        )
        const request = { from: ends[0], to: ends[1], profile, outside: false, campus: { directory: { pick } } }
        const trip = await lowerJourney(
          request as unknown as Request,
          new AbortController().signal,
          route,
          () => (p) => p,
        )
        expect(metres, `${from.number} to ${place.number}`).toBeCloseTo(trip.metres, 1)
        compared++
      }
    expect(compared).toBeGreaterThan(20)
  })
})

const listed: { n: string; key: string }[] = JSON.parse(/`(\{"source"[\s\S]*?)`/.exec(source)![1]).places

describe('the longest walk indoors', () => {
  it.each(profiles)('is the distance of its directions, and no sampled pair is longer: %s', slow, (profile) => {
    const { from, to, metres, line } = stats.furthest(profile)!
    expect(Math.abs(directions(from.key, to.key, profile)!.metres - metres)).toBeLessThan(0.02)
    expect(line.length).toBeGreaterThan(1)
    // Rooms spread over the campus, and every fifth room against the two ends.
    const counted = sample.filter((r) => stats.rooms.includes(r))
    const pairs = [
      ...counted.flatMap((a, i) => counted.slice(i + 1).map((b) => [a, b])),
      ...stats.rooms
        .filter((r, i) => inMain(r) && i % 5 === 0)
        .flatMap((r) => [
          [from, r],
          [r, to],
        ]),
    ]
    let longest = 0
    for (const [a, b] of pairs) if (a !== b) longest = Math.max(longest, directions(a.key, b.key, profile)?.metres ?? 0)
    expect(longest).toBeLessThanOrEqual(metres + 0.02)
  })

  it('keeps to the building or floor asked for', () => {
    const whole = stats.furthest('walk')!.metres
    for (const building of Object.keys(packet.buildings)) {
      const pair = stats.furthest('walk', { building })!
      expect([pair.from.building, pair.to.building]).toEqual([building, building])
      expect(pair.metres).toBeLessThanOrEqual(whole)
    }
    // The lab's lower level holds a washroom but none of the counted rooms.
    for (const storey of packet.storeys.filter((s) => s !== '11-1')) {
      const pair = stats.furthest('walk', { storey })!
      expect(new Set(pair.line.map((l) => l.storey))).toEqual(new Set([storey]))
      expect(pair.floors).toBe(0)
    }
    expect(stats.furthest('walk', { building: '99' })).toBeUndefined()
  })
})

describe('groups of rooms', () => {
  it.each(['building', 'storey'] as const)('counts every room once by %s, with ordered figures', (by) => {
    const field = stats.field('washroom', 'walk')
    const groups = stats.group('washroom', 'walk', by)
    expect(groups.reduce((sum, g) => sum + g.rooms, 0)).toBe(stats.rooms.length)
    expect(groups.reduce((sum, g) => sum + g.reached, 0)).toBe(field.filter((r) => r.metres !== undefined).length)
    expect(groups.reduce((sum, g) => sum + g.targets, 0)).toBe(
      stats.targets('washroom').filter((t) => groups.some((g) => g.id === t[by])).length,
    )
    for (const g of groups) {
      const all = field.filter((r) => r.room[by] === g.id && r.metres !== undefined).map((r) => r.metres!)
      expect(g.furthest.metres).toBe(Math.max(...all))
      expect(g.median).toBeLessThanOrEqual(g.p90)
      expect(g.p90).toBeLessThanOrEqual(g.furthest.metres!)
      expect(all.filter((m) => m <= g.median).length).toBeGreaterThanOrEqual(all.length / 2)
    }
  })
})
