import { existsSync, readFileSync } from 'node:fs'
import { gunzipSync } from 'fflate'
import { beforeAll, describe, expect, it } from 'vitest'
import { paletteContrast } from '@pgmaps/geo-toolkit/scales/paletteScale'
import { visitorDirectory } from '../../../scripts/indoor-maps/directory/rooms.mjs'
import {
  formatMarks,
  groupColour,
  groupIds,
  isMark,
  markColour,
  markInk,
  markKinds,
  markProblems,
  noDirections,
  onFloor,
  plainMarks,
  readMarks,
  searchMarks,
  wayFaced,
} from './campusMarks'
import { indoors } from './campusJourney'
import { campusStats, type StatsPacket } from './campusStats'
import entrances from './entrances.json'
import { groundTones } from './groundTones'
import { markEnd } from './markEnds'
import { createWalking } from './walking'

const text = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')
const read = (name: string) => JSON.parse(text(name))
const file = text('./campus-marks.json')
const marks = readMarks(JSON.parse(file))
const one = (id: string) => marks.find((mark) => mark.id === id)!
const found = (query: string) => searchMarks(marks, query).map((mark) => mark.id)

describe('the campus marks file', () => {
  it('reads and saves as the same text', () => {
    expect(marks.length).toBeGreaterThan(10)
    expect(JSON.parse(formatMarks(marks))).toEqual(JSON.parse(file))
    expect(formatMarks(marks)).toBe(file)
  })

  it('holds the defibrillators of the official map, and says how exact each is', () => {
    const aeds = marks.filter((mark) => mark.kind === 'aed')
    expect(aeds.map(({ id }) => id)).toEqual(['aed-07', 'aed-14'])
    for (const { id, note, source } of aeds) {
      expect(note, id).toMatch(/within about 10 metres/)
      expect(source, id).toMatch(/^UNBC Emergency Preparedness Map/)
    }
  })

  it('has every muster point of the official map, which has no 5 or 6', () => {
    const points = marks.filter((mark) => mark.kind === 'assembly-point')
    expect(points.map(({ name }) => name)).toEqual(
      [1, 2, 3, 4, 7, 8, 9, 10, 11, 12, 13].map((n) => 'Muster point ' + n),
    )
    expect(points.every((mark) => !onFloor(mark))).toBe(true)
  })

  it('has the logo each mark names, and where it came from', () => {
    const own = marks.flatMap(({ logo }) => logo ?? [])
    expect(own).toEqual(['david-douglas-garden', 'khasdzoon-yuskut'])
    const sources = JSON.parse(readFileSync(new URL('./logos/sources.json', import.meta.url), 'utf8'))
    for (const logo of own) {
      for (const name of [logo, logo + '-mark'])
        expect(existsSync(new URL(`./logos/${name}.svg`, import.meta.url)), name).toBe(true)
      expect(sources).toHaveProperty([logo])
    }
  })

  it('names what is wrong with a mark', () => {
    const good = { id: 'atm-1', kind: 'bank-machine', name: 'ATM', floor: '1', building: '07', at: [1, 2] }
    expect(markProblems(good)).toEqual([])
    expect(isMark(good)).toBe(true)
    const wrong: [object, RegExp][] = [
      [{ id: '07-204' }, /id must be/],
      [{ kind: 'toString' }, /kind "toString"/],
      [{ name: ' ' }, /needs a name/],
      [{ floor: '6' }, /no floor "6"/],
      [{ floor: '14-1' }, /not in building 07/],
      [{ building: '14' }, /not in building 14/],
      [{ at: [1] }, /two distances/],
      [{ at: [1, NaN] }, /two distances/],
      [{ room: 'Cashier' }, /room number/],
      [{ note: '' }, /note is empty/],
      [{ logo: 'logos/a.svg' }, /name of a file in logos/],
      [{ colour: 'red' }, /"colour" is not part/],
    ]
    for (const [change, problem] of wrong) {
      const problems = markProblems({ ...good, ...change })
      expect(problems, JSON.stringify(change)).toHaveLength(1)
      expect(problems[0]).toMatch(problem)
    }
    const twice = { format: 'campus-marks', version: 1, marks: [good, good] }
    expect(() => readMarks(twice)).toThrow('atm-1: Another mark has the same id.')
    expect(() => readMarks({ marks: [] })).toThrow('not a campus marks file')
  })
})

describe('finding a mark', () => {
  it('by its name, its kind and the words people use', () => {
    for (const query of ['bank machine', 'ATM', 'bmo', 'cash machine'])
      expect(found(query), query).toEqual(['bank-machine-07'])
    for (const query of ['pay station', 'parking pay', 'pay stations'.slice(0, -1)])
      expect(found(query)).toHaveLength(5)
    for (const query of ['campus map', 'map board'])
      expect(found(query), query).toEqual(expect.arrayContaining(['campus-map-06', 'campus-map-library']))
    expect(found('EV charging')).toEqual(['car-charger-lot-b', 'car-charger-03'])
    for (const query of ['help phone', 'emergency phone', 'help line']) expect(found(query), query).toHaveLength(7)
    expect(found('security')).toEqual(['information-desk-07'])
    expect(found('vending')).toHaveLength(2)
    expect(found('fireplace')).toEqual(['fireplace-07'])
    expect(found('water fountain')).toEqual(['bottle-filler-06'])
    expect(found('naloxone')).toHaveLength(13)
    expect(found('naloxone injectable')).toEqual(['naloxone-07-security', 'naloxone-05-medical-clinic'])
    expect(found('muster')).toHaveLength(11)
    expect(found('printer')).toHaveLength(3)
    expect(found('pregnant parking')).toHaveLength(3)
    expect(found('accessible parking')).toHaveLength(12)
    expect(found('')).toEqual([])
    expect(found('a')).toEqual([])
  })

  it('keeps safety points and reserved parking off the map until they are asked for', () => {
    const shown = plainMarks(marks)
    const kinds = ['assembly-point', 'emergency-phone', 'naloxone', 'accessible-parking', 'pregnancy-parking'] as const
    for (const kind of kinds) {
      const [first] = marks.filter((mark) => mark.kind === kind)
      expect(first, kind).toBeDefined()
      expect(shown.some((mark) => mark.kind === kind)).toBe(false)
      expect(plainMarks(marks, first.id)).toHaveLength(shown.length + 1)
      expect(found(first.name)).toContain(first.id)
    }
    expect(shown.some((mark) => mark.kind === 'aed')).toBe(true)
  })

  it('leaves out the labels that a visitor turned off, but not the place that is chosen', () => {
    const lots = marks.filter((mark) => mark.kind === 'parking-lot')
    const shown = plainMarks(marks, lots[0].id, false, new Set(['parking']))
    expect(shown.filter((mark) => mark.kind === 'parking-lot')).toEqual([lots[0]])
    expect(shown.some((mark) => mark.kind === 'bike-shelter' || mark.kind === 'bus-stop')).toBe(false)
    expect(shown.some((mark) => mark.kind === 'garden')).toBe(true)
    const places = new Set(['places'] as const)
    expect(plainMarks(marks, undefined, false, places).some((mark) => mark.kind === 'aed')).toBe(false)
    expect(plainMarks(marks, undefined, true, places).some((mark) => mark.kind === 'aed')).toBe(true)
  })

  it('keeps the signs for whoever asks for a sign', () => {
    const signs = marks.filter((mark) => mark.kind === 'sign')
    expect(signs).toHaveLength(31)
    expect(plainMarks(marks, undefined, true).some((mark) => mark.kind === 'sign')).toBe(false)
    expect(plainMarks(marks, signs[0].id, true)).toContain(signs[0])
    for (const query of ['sign', 'signs', 'signage'])
      expect(found(query), query).toEqual(expect.arrayContaining(signs.map(({ id }) => id)))
    expect(found('entrance sign')).toEqual(['sign-entrance-east', 'sign-entrance-west'])
    for (const query of ['main entrance', 'parking lot', 'Neyoh', 'direction'])
      expect(
        found(query).filter((id) => id.startsWith('sign-')),
        query,
      ).toEqual([])
  })

  it('finds the names on the Winter Garden glass', () => {
    for (const query of ['The 16,000', '16,000 names']) expect(found(query), query).toEqual(['artwork-the-16000'])
    const shown = (chosen?: string) => plainMarks(marks, chosen, true).some(({ id }) => id === 'artwork-the-16000')
    expect([shown(), shown('artwork-the-16000')]).toEqual([false, true])
  })

  it('finds the signs of the road by what they are, and never leads to one', () => {
    const road = marks.filter((mark) => mark.kind === 'road-sign')
    expect(road).toHaveLength(113)
    expect(plainMarks(marks, undefined, true).some((mark) => mark.kind === 'road-sign')).toBe(false)
    expect(found('stop sign')).toHaveLength(23)
    expect(found('stop signs')).toHaveLength(23)
    expect(found('yield sign')).toHaveLength(3)
    expect(found('charging sign')).toEqual(['road-charging-1'])
    expect(found('road sign')).toEqual(expect.arrayContaining(road.map(({ id }) => id)))
    for (const query of ['sign', 'signs', 'stop', 'bus stop', 'Parking Lot B', 'crossing'])
      expect(
        found(query).filter((id) => id.startsWith('road-')),
        query,
      ).toEqual([])
    expect(noDirections('road-sign')).toBe(true)
  })

  it('finds a flagpole by a word for it, and puts no symbol on the map for one', () => {
    const poles = marks.filter((mark) => mark.kind === 'flagpole').map(({ id }) => id)
    expect(poles).toHaveLength(5)
    for (const query of ['flag pole', 'flagpole', 'flag poles', 'flags', 'Flagpoles'])
      expect(found(query), query).toEqual(poles)
    for (const query of ['bus loop', 'Parking Lot A', 'lot a'])
      expect(
        found(query).filter((id) => poles.includes(id)),
        query,
      ).toEqual([])
    expect(plainMarks(marks, undefined, true).some((mark) => mark.kind === 'flagpole')).toBe(false)
    const pole = { id: 'a', kind: 'flagpole', name: 'A', floor: 'outdoors', at: [-122.81, 53.89], flag: 'canada' }
    expect(markProblems(pole)).toEqual([])
    const indoors = { floor: '1', building: '07', at: [1, 2] }
    for (const change of [{ flag: 'pirate' }, { flag: 'toString' }, { kind: 'aed' }, indoors])
      expect(markProblems({ ...pole, ...change }), JSON.stringify(change)).toHaveLength(1)
  })

  it('says how a fire hydrant outdoors looks and which way it faces, and nothing else does', () => {
    const hydrant = { id: 'a', kind: 'hydrant', name: 'A', floor: 'outdoors', at: [-122.81, 53.89], faces: 90 }
    expect(markProblems(hydrant)).toEqual([])
    const looks = { ...hydrant, paint: 'red', height: 0.8 }
    expect(markProblems(looks)).toEqual([])
    for (const change of [{ paint: 'green' }, { paint: 'toString' }, { height: 7 }, { height: '1' }, { kind: 'sign' }])
      expect(markProblems({ ...looks, ...change }), JSON.stringify(change)).toHaveLength(1)
    for (const more of [{ shape: 'upright' }, { bothSides: true }, { flag: 'canada' }])
      expect(markProblems({ ...hydrant, ...more }), JSON.stringify(more)).toHaveLength(1)
  })

  it('says how a help phone outdoors looks, which way it faces and its number, and nothing else does', () => {
    const phone = { id: 'a', kind: 'emergency-phone', name: 'A', floor: 'outdoors', at: [-122.81, 53.89], faces: 90 }
    const looks = { ...phone, paint: 'olive', booth: 8 }
    expect(markProblems(phone)).toEqual([])
    expect(markProblems(looks)).toEqual([])
    for (const change of [{ paint: 'cream' }, { paint: 'toString' }, { booth: 1.5 }, { booth: '8' }, { height: 1 }])
      expect(markProblems({ ...looks, ...change }), JSON.stringify(change)).toHaveLength(1)
    expect(markProblems({ ...phone, kind: 'aed', faces: undefined, booth: 8 })).toHaveLength(1)
    expect(markProblems({ ...phone, floor: '1', building: '07', at: [1, 2], faces: undefined, booth: 8 })).toHaveLength(
      1,
    )
  })

  it('says what a sign or a board outdoors looks like in 3D, and nothing else does', () => {
    const sign = { id: 'a', kind: 'sign', name: 'A', floor: 'outdoors', at: [-122.81, 53.89], shape: 'upright' }
    expect(markProblems(sign)).toEqual([])
    const indoors = { floor: '1', building: '07', at: [1, 2] }
    for (const change of [{ shape: 'Tall one' }, { shape: 'toString' }, { shape: 4 }, { kind: 'aed' }, indoors])
      expect(markProblems({ ...sign, ...change }), JSON.stringify(change)).toHaveLength(1)
    expect(markProblems({ ...sign, says: 'Agora' })).toEqual([])
    for (const change of [{ says: ' ' }, { says: 3 }, { says: 'Agora', shape: undefined }])
      expect(markProblems({ ...sign, ...change }), JSON.stringify(change)).toHaveLength(1)
  })
  it('says which way a sign or a board outdoors faces, and nothing else does', () => {
    const sign = { id: 'a', kind: 'sign', name: 'A', floor: 'outdoors', at: [-122.81, 53.89], faces: 0 }
    expect(markProblems(sign)).toEqual([])
    expect(markProblems({ ...sign, bothSides: true })).toEqual([])
    const indoors = { floor: '1', building: '07', at: [1, 2] }
    for (const change of [
      { faces: 360 },
      { faces: 1.5 },
      { faces: '90' },
      { kind: 'aed' },
      indoors,
      { bothSides: false },
      { faces: undefined, bothSides: true },
    ])
      expect(markProblems({ ...sign, ...change }), JSON.stringify(change)).toHaveLength(1)
    expect([0, 22, 23, 185, 340, 359].map((degrees) => wayFaced(degrees).name)).toEqual([
      'north',
      'north',
      'north-east',
      'south',
      'north',
      'north',
    ])
  })

  it('lists everything for cyclists, and the parking lots', () => {
    expect(found('bike').sort()).toEqual([
      'bike-lockers-10',
      'bike-rack-04',
      'bike-rack-08',
      'bike-rack-11',
      'bike-rack-library-stair',
      'bike-repair-09',
      'bike-shelter-08',
      'bike-shelter-bus-loop',
      'shower-07',
      'shower-08',
    ])
    expect(found('shower')).toHaveLength(2)
    expect(found('parking lot').filter((id) => id.startsWith('parking-lot-'))).toHaveLength(12)
    expect(found('residence')).toEqual(expect.arrayContaining(['residence-1', 'residence-2']))
  })

  it('finds the new garden by its own name and the older one it grew from', () => {
    for (const query of ['Khasdzoon', 'botanical garden', 'David Douglas'])
      expect(found(query), query).toContain('garden-botanical')
    expect(found('labyrinth')).toEqual(['garden-labyrinth'])
    expect(found('Rotary Pavilion')).toContain('garden-rotary-pavilion')
    for (const query of ['Barber Bridge', 'footbridge']) expect(found(query), query).toEqual(['garden-barber-bridge'])
    expect(found('community garden')).toContain('garden-community')
  })

  it('offers an emergency exit only to someone who asks for one', () => {
    expect(found('exit')).toEqual([])
    expect(found('door')).toEqual([])
    expect(found('emergency exit')).toEqual(['exit-07-south-west', 'exit-07-south-east'])
  })
})

describe('walking to a mark', () => {
  let campus: Parameters<typeof markEnd>[1]
  const packet: StatsPacket = JSON.parse(
    new TextDecoder().decode(gunzipSync(readFileSync(new URL('./campus-stats.bin', import.meta.url)))),
  )
  const stats = campusStats(packet)
  beforeAll(async () => {
    const { directory } = await visitorDirectory()
    campus = {
      directory,
      network: createWalking(read('./trails.json'), read('./campus-paths.json'), read('./approaches.json')),
    } as typeof campus
  })

  it('never leads to an emergency exit, nor lists one as an entrance', () => {
    const exits = marks.filter((mark) => mark.kind === 'emergency-exit')
    expect(exits).toHaveLength(2)
    for (const exit of exits) {
      expect(markEnd(exit, campus, stats)).toBeUndefined()
      const doors = entrances.candidates.filter((door) => door.floor === exit.floor)
      const away = doors.map((door) => Math.hypot(door.x - exit.at[0], door.z - exit.at[1]))
      expect(Math.min(...away)).toBeGreaterThan(5)
    }
  })

  it('never leads to what is for an alarm, a fire or drivers, wherever it is', () => {
    const never = Object.keys(markKinds).filter((kind) => noDirections(kind as keyof typeof markKinds))
    expect(never.sort()).toEqual([
      'assembly-point',
      'emergency-exit',
      'fire-alarm',
      'fire-extinguisher',
      'flagpole',
      'hydrant',
      'refuge-area',
      'road-sign',
      'speed-bump',
    ])
    for (const kind of never)
      expect(markEnd({ ...one('cashier-windows-07'), kind: kind as 'fire-alarm' }, campus, stats), kind).toBeUndefined()
  })

  it('ends on the closest path for a mark outdoors, if there is one', () => {
    const { network } = campus
    const { x_m_per_degree: mx, y_m_per_degree: my } = network.walks.projection
    const [lng, lat] = network.onEdge(network.walks.edges[0].id, [-122.8136, 53.8915]).coordinate
    // Made up. No bus stops here.
    const stop = (north: number) => ({
      id: 'made-up',
      kind: 'bus-stop' as const,
      name: 'Made up',
      floor: 'outdoors' as const,
      at: [lng, lat + north / my] as [number, number],
    })
    const end = markEnd(stop(3), campus)!
    expect(end.metres).toBeLessThanOrEqual(3.01)
    expect(end.place.name).not.toContain('map point')
    const { coordinate } = end.place as unknown as { coordinate: [number, number] }
    expect(Math.hypot((coordinate[0] - lng) * mx, (coordinate[1] - lat) * my)).toBeLessThan(7)
    expect(markEnd(stop(5000), campus)).toBeUndefined()
  })

  it('ends at a listed place on the same floor, close by, for every other mark indoors', () => {
    const ends = marks
      .filter((mark) => onFloor(mark) && !markKinds[mark.kind].avoid)
      .map((mark) => {
        const end = markEnd(mark, campus, stats)
        expect(end, mark.id).toBeDefined()
        const { place, metres = 0 } = end!
        // The Sport Centre's places are in a list of their own, which says their building.
        if (indoors(place)) expect(place.floor, mark.id).toBe(mark.floor)
        else expect(mark.building, mark.id).toBe('14')
        expect(metres, mark.id).toBeLessThan(30)
        return [mark.id, place.name, Math.round(metres)]
      })
    expect(ends).toContainEqual(['cashier-windows-07', '07-204', 0])
  })

  it('ends beside a path for those of the marks outdoors that are near one', () => {
    const far = marks
      .filter((mark) => !onFloor(mark) && !noDirections(mark.kind) && !markEnd(mark, campus))
      .map((mark) => mark.id)
    // The walking paths do not go there yet. The places still show on the map.
    expect(far.sort()).toEqual([
      'help-phone-lot-a-east',
      'help-phone-lot-a-south',
      'parking-lot-c',
      'sign-entrance-west',
      'sign-lot-c-gate',
    ])
  })

  it('needs no walking network where the mark has a listed room', () => {
    expect(markEnd(one('cashier-windows-07'), campus)?.metres).toBeUndefined()
    expect(markEnd(one('bank-machine-07'), campus)).toBeUndefined()
  })
})

it.each([false, true])('has a symbol that reads on each colour (dark map %s)', (dark) => {
  const colours = groupIds.map((id) => groupColour(id, dark))
  for (const colour of colours) expect(paletteContrast(colour, markInk(dark))).toBeGreaterThanOrEqual(4.5)
  expect(new Set(colours).size).toBe(groupIds.length)
  expect(markColour({ kind: 'aed' }, dark)).toBe(groupColour('safety', dark))
})

it('has colours that stand off a dark map', () => {
  // On pavement and garden beds, which are paler, the rim sets them off: it is what the symbol is drawn in.
  const { grass, woods } = groundTones.simple.dark
  for (const ground of ['#0e0e0e', grass, woods])
    for (const id of groupIds) expect(paletteContrast(groupColour(id, true), ground)).toBeGreaterThanOrEqual(3)
})
