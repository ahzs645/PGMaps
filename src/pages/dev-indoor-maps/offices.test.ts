import { existsSync, readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { visitorDirectory } from '../../../scripts/indoor-maps/directory/rooms.mjs'
import { modelRooms } from './modelNumbers'
import {
  groupKinds,
  lacks,
  officeDirectory,
  officeName,
  placeNumber,
  placeParams,
  type OfficeGroup,
  type OfficePacket,
  type Offices,
  type WalkPlace,
} from './offices'
import { pinLabel } from './roomLabels'
import { readPlace, routeParams } from './routeLink'
import visitor from './visitor.json'
import { createWalking } from './walking'

const file = (name: string) => new URL(name, import.meta.url)
const read = (name: string) => JSON.parse(readFileSync(file(name), 'utf8'))
const packet: OfficePacket = read('./campus-directory.json')
const sources: Record<string, string> = read('./logos/sources.json')

let offices: Offices
let campus: Parameters<typeof officeDirectory>[1]
beforeAll(async () => {
  const visitors = await visitorDirectory()
  campus = {
    ...visitors,
    network: createWalking(read('./trails.json'), read('./campus-paths.json'), read('./approaches.json')),
    modelRooms: modelRooms(read('./model-numbers.json'), visitor.sha256, visitors.directory),
  }
  offices = officeDirectory(packet, campus)
})
const first = (query: string) => {
  const [entry] = offices.search(query)
  return entry && officeName(entry)
}

describe('the campus directory', () => {
  it('shows every room given for a group, and nearly every office of a person', () => {
    const lost = packet.groups.flatMap((g) =>
      (g.rooms ?? []).filter((r) => !offices.placeOf(r.room)).map((r) => r.room),
    )
    expect(lost).toEqual([])
    const offs = packet.people.flatMap((p) => p.rooms)
    // Published numbers that no drawing has. A refresh that loses many more has misread the pages.
    expect(offs.filter((room) => !offices.placeOf(room)).length).toBeLessThan(offs.length * 0.03)
  })

  it('has whole entries: known kinds, parents, groups and logos', () => {
    const ids = new Set(packet.groups.map((g) => g.id))
    expect(ids.size).toBe(packet.groups.length)
    for (const g of packet.groups) {
      expect(groupKinds, g.id).toHaveProperty(g.kind)
      expect(new URL(g.url).protocol, g.id).toBe('https:')
      if (g.parent) expect(ids, g.id).toContain(g.parent)
      for (const { enter } of g.rooms ?? []) if (enter) expect(offices.placeOf(enter), g.id).toHaveProperty('key')
      if (g.logo) {
        const files = ['.svg', '.webp', '.png'].filter((type) => existsSync(file('./logos/' + g.logo + type)))
        expect(files, g.logo).toHaveLength(1)
        expect(sources, g.logo).toHaveProperty([g.logo])
      }
    }
    expect(packet.people.flatMap((p) => p.groups.filter((id) => !ids.has(id)))).toEqual([])
  })

  it('keeps contact details and postal addresses on the source pages', () => {
    const people = JSON.stringify(packet.people)
    expect(people).not.toMatch(/@/)
    expect(people).not.toMatch(/\d{3}[-. ]\d{3}[-. ]\d{4}/)
    expect(people).not.toMatch(/\b[A-Z]\d[A-Z] ?\d[A-Z]\d\b/)
  })
})

describe('rooms that are one place', () => {
  const shown = (room: string) => {
    const place = offices.placeOf(room)
    const found = place && offices.combined(place)
    return found && [found.group.id, ...found.rooms.map(placeNumber)]
  }
  it('gives all of them for any of them, the main room first', () => {
    for (const room of ['06-350', '06-352']) expect(shown(room)).toEqual(['over-the-edge', '06-350', '06-352'])
    for (const room of ['06-254', '06-260']) expect(shown(room)).toEqual(['moose', '06-254', '06-260'])
    // Two cafés in two buildings, and a room of one's own.
    for (const room of ['10-1310', '06-240', '06-370']) expect(shown(room)).toBeUndefined()
  })
  it('is named once on the map, with every number', () => {
    const labels = offices.mapLabels()
    expect(labels.get('06-350')).toEqual({ rank: 'room', text: 'Over the Edge\n06-350, 06-352' })
    expect(labels.get('06-352')?.rank).toBe('never')
    expect(labels.get('06-254')?.text).toBe('Thirsty Moose Pub\n06-254, 06-260')
    // A café of its own keeps the drawing's label.
    expect(labels.has('10-1310')).toBe(false)
  })
  it('is on the pin too, in place of what the drawing calls the room', () => {
    const labels = offices.mapLabels()
    const drawn = { rank: 'room', text: 'Research Lab' } as const
    expect(pinLabel('10-2054', drawn, labels.get('10-2054'))).toBe('Robotics Lab · 10-2054')
    expect(pinLabel('10-3540', undefined, labels.get('10-3540'))).toBe('NBC-NIRS · 10-3540')
    expect(pinLabel('10-2048', drawn, labels.get('10-2048'))).toBe('Research Lab · 10-2048')
  })
  it('leads to the front room from any of them, where one is set', () => {
    const front = (room: string) => placeNumber(offices.frontOf(offices.placeOf(room)!))
    expect(front('06-352')).toBe('06-350')
    expect(front('06-350')).toBe('06-350')
    // The pub is one place with no front room.
    expect(front('06-260')).toBe('06-260')
    expect(front('06-370')).toBe('06-370')
  })
  it('puts the front room first, and lists there who is in the others', () => {
    const person = { slug: 'ada', name: 'Ada Example', titles: [], rooms: ['06-350'], groups: [] }
    const groups = packet.groups.map((g) => (g.id === 'over-the-edge' ? { ...g, front: '06-352' } : g))
    const turned = officeDirectory({ ...packet, groups, people: [person] }, campus)
    const front = turned.frontOf(turned.placeOf('06-350')!)
    expect(placeNumber(front)).toBe('06-352')
    expect(turned.combined(front)?.rooms.map(placeNumber)).toEqual(['06-352', '06-350'])
    expect(turned.mapLabels().get('06-352')?.text).toBe('Over the Edge\n06-352, 06-350')
    expect(turned.here(front).map(officeName)).toEqual(['Over the Edge', 'Ada Example'])
    expect(placeNumber(turned.mainOf(turned.find({ group: 'over-the-edge' })!)!)).toBe('06-352')
  })
  it('sends directions for a room inside to the one it is entered through', () => {
    const way = (room: string) => {
      const place = offices.wayIn(offices.placeOf(room)!)
      return place && placeNumber(place)
    }
    expect(way('07-142')).toBe('07-148')
    // A group's own rooms, and one with a front room.
    expect(way('06-254')).toBe('06-260')
    expect(way('06-352')).toBe('06-350')
    // Reached by itself, and not known.
    expect(way('07-148')).toBeUndefined()
    expect(way('07-702')).toBeUndefined()
    for (const [enter, rooms] of Object.entries(packet.entrances ?? {}))
      for (const room of rooms) {
        expect(offices.placeOf(room), room).toHaveProperty('number')
        expect(way(room), room).toBe(enter)
      }
  })
  it('is said only where a group has several rooms on a floor', () => {
    for (const g of packet.groups)
      if (g.together)
        expect(
          g.rooms?.every(({ room }) => shown(room)?.[0] === g.id),
          g.id,
        ).toBe(true)
  })
})

describe('finding an office', () => {
  it.each([
    ['nugss', '06-370'],
    ['nbcgss', '07-168'],
    ['grad lounge', '10-3016'],
    ['nbcgss food bank', '10-3013'],
    ['nugss food bank', '06-370'],
    ['pride center', '06-344'],
    ["woman's centre", '07-213'],
    ['parking services', '07-208'],
    ['degrees', '10-1310'],
    ['bird cave', '04-235'],
    ['avian behaviour', '04-235'],
    ['thirsty moose', '06-254'],
    ['cashiers office', '07-204'],
    ['Northern BC Archives', '05-423'],
    ['northern analytical laboratory services', '04-234'],
    ['nals', '04-234'],
    ['registrar', '07-702'],
    ['nirs lab', '10-3540'],
    ['near infrared spectroscopy', '10-3540'],
    ['robotics lab', '10-2054'],
    ['graphics lab', '08-361'],
    ['matter team', '04-106'],
    ['northern fire', '04-250'],
    ['health research institute', '10-1506'],
    ['dna sequencing', '04-404'],
    ['research data centre', '05-135C'],
  ])('%s is at %s', (query, room) => {
    const [entry] = offices.search(query)
    expect(entry?.group?.rooms?.[0].room).toBe(room)
  })

  it('needs every word, ignores accents and small words, and says nothing for a filler', () => {
    expect(offices.search('parking zebra')).toEqual([])
    expect(offices.search('the office')).toEqual([])
    expect(offices.search('')).toEqual([])
    expect(first('where is the bookstore')).toBe('UNBC Bookstore')
  })

  it('finds a person by name in either order and by title', () => {
    const person = packet.people.find((p) => p.rooms.length && p.name.split(' ').length === 2)!
    const [given, family] = person.name.split(' ')
    for (const query of [person.name, family + ', ' + given])
      expect(offices.search(query).map((e) => e.person?.slug)).toContain(person.slug)
  })

  it('finds who is at a room, by its number or the place chosen on the map', () => {
    expect(offices.search('7-204').map(officeName)).toContain('Cashier Office')
    expect(offices.at(offices.placeOf('06-370')!).map(officeName)).toEqual(
      expect.arrayContaining(['Northern Undergraduate Student Society', 'NUGSS Food Bank']),
    )
  })

  it('shows a bay that is not drawn at its room', () => {
    expect(placeNumber(offices.placeOf('09-272B')!)).toBe('09-272')
  })
})

describe('what stands for an organization on the map', () => {
  const labels = (id: string, change: Partial<OfficeGroup>) => {
    const groups = packet.groups.map((g) => (g.id === id ? { ...g, ...change } : g))
    return officeDirectory({ ...packet, groups }, campus).mapLabels()
  }
  const marks = (id: string, change: Partial<OfficeGroup>) =>
    [...labels(id, change)].flatMap(([room, { mark }]) => (mark ? [[room, mark]] : []))

  it('changes nothing until someone chooses', () => {
    expect([...offices.mapLabels().values()].some(({ mark }) => mark)).toBe(false)
  })

  it('has its logo or its icon at its main room', () => {
    expect(marks('nugss', { show: 'logo' })).toEqual([['06-370', 'logo/nugss']])
    expect(marks('degrees', { icon: 'coffee', show: 'icon' })).toHaveLength(1)
    // An icon stands in for a logo that is missing, and not for one that is there.
    expect(marks('gis-lab', { logo: undefined, icon: 'computer' })).toEqual([['08-125', 'icon/computer']])
    expect(marks('nugss', { icon: 'people' })).toEqual([])
  })

  it('has its name alone when that is chosen', () => {
    expect(marks('nugss', { icon: 'people', show: 'name' })).toEqual([])
    expect(labels('nugss', { show: 'name' }).has('06-370')).toBe(true)
  })

  it('finds all its rooms, floor by floor', () => {
    const [entry] = offices.search('Northern Analytical Laboratory Services')
    expect(offices.floorsOf(entry).map((places) => places.map(placeNumber))).toEqual([
      expect.arrayContaining(['04-234', '04-212', '04-229', '04-246']),
      expect.arrayContaining(['04-333', '04-311']),
      ['04-414'],
    ])
  })

  it('tells what an entry is without', () => {
    const [one, two] = [
      { id: 'a', name: 'A', kind: 'service', url: 'https://a.ca/' },
      {
        id: 'b',
        name: 'B',
        kind: 'service',
        url: 'https://a.ca/',
        logo: 'b',
        rooms: [{ room: '07-150', source: 'x' }],
      },
    ] as OfficeGroup[]
    expect(lacks(one, 'room', [one])).toBe(true)
    expect(lacks(two, 'room', [two])).toBe(false)
    expect(lacks(two, 'logo', [two])).toBe(false)
    expect(lacks(one, 'hours', [one])).toBe(true)
    expect(lacks(one, 'website', [one])).toBe(false)
    // A page they share is neither's own.
    expect(lacks(one, 'website', [one, two])).toBe(true)
  })
})

describe('the link to a place', () => {
  const opened = (search: string) => readPlace(campus as Parameters<typeof readPlace>[0], search)

  it('opens the same room, or starts there', () => {
    const room = offices.placeOf('07-150')!
    expect(placeParams(room).toString()).toBe('room=07-150&floor=1')
    expect(opened('?' + placeParams(room))).toEqual({ room })
    expect(placeParams(room, true).toString()).toBe('from=07-150&floor=1')
    expect(opened('?' + placeParams(room, true))).toEqual({ from: room })
    const walks = packet.groups
      .flatMap((g) => g.rooms ?? [])
      .flatMap((r) => offices.placeOf(r.room) ?? [])
      .filter((place): place is WalkPlace => !('number' in place))
    expect(walks.length).toBeGreaterThan(50)
    for (const place of walks) expect(opened('?' + placeParams(place, true))).toEqual({ from: place })
  })

  it('opens a room the map only shows, and one on two floors', () => {
    const shown = packet.groups.flatMap((g) => g.rooms ?? []).map((r) => offices.placeOf(r.room)!)
    expect(shown.some((place) => 'number' in place)).toBe(true)
    for (const place of shown) expect(opened('?' + placeParams(place))).toEqual({ room: place })
  })

  it('opens nothing for a room there is not, and leaves whole routes to the route link', () => {
    for (const bad of ['', '?room=', '?room=99-999', '?room=' + 'x'.repeat(100), '?from=nowhere'])
      expect(opened(bad), bad).toBeUndefined()
    expect(opened('?from=07-150&to=05-123')).toBeUndefined()
  })

  it('leaves the address once something else is opened, and keeps a floor of its own', () => {
    expect(routeParams('?room=07-150&floor=1&view=trails').toString()).toBe('view=trails')
    expect(routeParams('?from=07-150&floor=1').toString()).toBe('')
    expect(routeParams('?floor=1').toString()).toBe('floor=1')
  })
})
