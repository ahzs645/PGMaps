import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { visitorDirectory } from '../../../../scripts/indoor-maps/directory/rooms.mjs'
import { modelRooms } from '../modelNumbers'
import { officeDirectory, placeNumber, type OfficePacket, type OfficePlace, type Offices } from '../offices'
import visitor from '../visitor.json'
import { createWalking } from '../walking'
import { campusChecks, campusLifts, searchCampusParts, type CampusContext } from './campusPart'
import { officeChecks, searchOffices, type OfficeContext } from './officePart'

const read = (name: string) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url), 'utf8'))
const packet: OfficePacket = read('campus-directory.json')
let campus: Parameters<typeof officeDirectory>[1] & CampusContext['campus']
let offices: Offices
beforeAll(async () => {
  const visitors = await visitorDirectory()
  campus = {
    ...visitors,
    network: createWalking(read('trails.json'), read('campus-paths.json'), read('approaches.json')),
    modelRooms: modelRooms(read('model-numbers.json'), visitor.sha256, visitors.directory),
  }
  offices = officeDirectory(packet, campus)
})
const calls = () => ({
  goTo: vi.fn(),
  onPlace: vi.fn<(place: OfficePlace) => void>(),
  onOffice: vi.fn(),
  onPerson: vi.fn(),
  onLook: vi.fn(),
})

describe('rooms, lifts and stairs', () => {
  const search = (query: string) => {
    const on = calls()
    return { on, found: searchCampusParts({ campus, ...on }, query) }
  }
  it('finds a room by its number and chooses it', () => {
    const { on, found } = search('07-240')
    expect(found[0]).toMatchObject({ kind: 'Rooms', name: '07-240' })
    found[0].open()
    expect(placeNumber(on.onPlace.mock.calls[0][0])).toBe('07-240')
  })
  it('finds lifts by either word, and stairs under their own heading', () => {
    expect(new Set(search('lift').found.map(({ kind }) => kind))).toContain('Lifts')
    expect(search('elevator').found.some(({ kind }) => kind === 'Lifts')).toBe(true)
    const stairs = search('03-S1').found
    expect(stairs.length).toBeGreaterThan(0)
    expect(stairs.every(({ kind }) => kind === 'Stairs')).toBe(true)
  })
  it('lists the lifts that the map marks as unsure, once each', () => {
    const [check] = campusChecks(calls())
    const names = [...check.run()].map((problem) => problem!.name)
    expect(names).toEqual(campusLifts.filter(({ stops }) => stops.some(({ unsure }) => unsure)).map(({ name }) => name))
  })
})

describe('offices and people', () => {
  const context = (more: Partial<OfficeContext> = {}): OfficeContext => ({ offices, wrong: [], ...calls(), ...more })
  const run = (own: OfficeContext, id: string) =>
    [
      ...officeChecks(own)
        .find((check) => check.id === id)!
        .run(),
    ].filter((problem) => !!problem)
  it('opens an office in its step', () => {
    const own = context()
    const group = packet.groups.find((g) => g.rooms?.length)!
    const item = searchOffices(own, group.name).find(({ id }) => id === group.id)!
    expect(item.kind).toBe('Offices')
    item.open()
    expect(own.goTo).toHaveBeenCalledWith('offices')
    expect(own.onOffice).toHaveBeenCalledWith(group.id)
  })
  it('finds a room that is not on the map', () => {
    const groups = [
      { ...packet.groups[0], rooms: [{ room: '99-999', source: 'https://example.org' }] },
      ...packet.groups.slice(1),
    ]
    const own = context({ offices: officeDirectory({ ...packet, groups }, campus) })
    expect(run(context(), 'offices-unmapped')).toEqual([])
    expect(run(own, 'offices-unmapped').map(({ message }) => message)).toEqual(['99-999'])
  })
  it('passes on what stops a save', () => {
    const own = context({ wrong: [{ id: packet.groups[0].id, message: 'Made-up reason' }] })
    expect(run(own, 'offices-wrong')).toMatchObject([{ name: packet.groups[0].name, message: 'Made-up reason' }])
  })
})
