import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { visitorDirectory } from '../../../scripts/indoor-maps/directory/rooms.mjs'
import type { Campus } from './campus'
import type { CampusMapData } from './campusJourney'
import { withoutHiddenPlaces } from './hiddenPlaces'
import { withLowerFloors } from './lowerFloors'
import { modelRooms } from './modelNumbers'
import { withRoomNames } from './roomNames'
import visitor from './visitor.json'
import { createWalking } from './walking'

import { serviceAdvice } from './serviceAdvice'
import { readCampusTime } from './openHours'
import { visitorSearch, routeEndpoint } from './visitorSearch'
import { officeName, officeDirectory, placeNumber } from './offices'
import { readMarks, searchMarks } from './campusMarks'
const read = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
const packaged = (await visitorDirectory()) as Campus
const network = createWalking(read('./trails.json'), read('./campus-paths.json'), read('./approaches.json'))
const connected = withRoomNames(withoutHiddenPlaces(withLowerFloors(packaged)))
const campus: CampusMapData & { modelRooms: ReturnType<typeof modelRooms> } = {
  ...connected,
  network,
  modelRooms: modelRooms(read('./model-numbers.json'), visitor.sha256, connected.directory),
}
const offices = officeDirectory(read('./campus-directory.json'), campus)
const find = (query: string) => visitorSearch(campus, campus.modelRooms, query, offices)

describe('visitor searches against the shipped directory and the drawing', () => {
  it.each([
    ['Medical Clinic', 'Medical Clinic', '05-161'],
    ['clinic', 'Medical Clinic', '05-161'],
    ['library', 'Geoffrey R. Weller Library', '05-136'],
    ['Parking Services', 'Parking Services', '07-208'],
    ['bookstore', 'UNBC Bookstore', '07-240'],
    ['coffee', 'Degrees Coffee Co.', '10-1310'],
  ])('finds %s by name and uses its actual entrance', (input, name, id) => {
    const result = find(input)
    const [entry] = result.entries
    if (input !== 'bookstore') expect(officeName(result.rows[0])).toBe(name)
    expect(officeName(entry)).toBe(name)
    expect(placeNumber(routeEndpoint(offices.mainOf(entry), offices)!)).toBe(id)
  })
  it.each([
    ['05-161', '05-161'],
    ['07240', '07-240'],
    ['07-240', '07-240'],
    ['7 240', '07-240'],
    ['101060', '10-1060'],
    ['10 1060', '10-1060'],
    ['06-201', '06-201'],
    ['05-165', '05-165'],
    ['06350', '06-350'],
    ['Room 06-350', '06-350'],
    ['  room   6-350 ', '06-350'],
  ])('keeps %s exact even when there are other desks', (input, expected) => {
    expect(find(input).roomFirst).toBe(true)
    expect(find(input).places.map(placeNumber)).toEqual([expected])
  })
  it.each(['04-313', '04313', 'Room 4 313'])('keeps %s on the drawing without offering a route to 05-313', (input) => {
    const result = find(input)
    expect(result.locations.map(placeNumber)).toEqual(['04-313'])
    expect(result.mapOnly).toMatch(/Directions unavailable/)
    expect(result.places).toEqual([])
    expect(result.entries).toEqual([])
  })
  it.each([
    ['cofee', 'Coffee'],
    ['libary', 'Library'],
    ['Weller Libary', 'Weller Library'],
    ['07-24O', '07-240'],
    ['booksotre', 'Bookstore'],
    ['washrom', 'Washroom'],
  ])('requires confirmation before changing %s', (input, label) => {
    expect(find(input)).toMatchObject({ places: [], entries: [], locations: [], suggestion: label })
    const accepted = find(label)
    expect(accepted.places.length + accepted.entries.length).toBeGreaterThan(0)
  })
  it('retains amenity details and multiple desks and resolves the path sign', () => {
    expect(find('bathroom')).toEqual(find('washroom'))
    expect(find('bathroom').places.length).toBeGreaterThan(2)
    expect(find('lift')).toEqual(find('elevator'))
    expect(find('lift').places.length).toBeGreaterThan(1)
    expect(find('bus stop')).toEqual(find('bus shelter'))
    expect(find('bus stop').places.map(placeNumber)).toEqual(['P01'])
    expect(find('reception').places.length).toBeGreaterThan(1)
    const query = find('accessible parking')
    expect(searchMarks(readMarks(read('./campus-marks.json')), query.term)).toHaveLength(12)
  })
  it('groups only duplicate service rows, preserving the other desk and the numbered entrance', () => {
    const result = find('Bookstore')
    expect(result.places.map(placeNumber)).toContain('07-240')
    expect(result.roomFirst).toBe(true)
    expect(find('library').roomFirst).toBe(false)
    expect(officeName(find('Weller Library').rows[0])).toBe('Geoffrey R. Weller Library')
    expect(result.rows.map(officeName)).not.toContain('UNBC Bookstore')
    expect(find('Parking Services').rows.map(officeName)).toContain('Parking Services')
    const printing = find('Printing Office')
    expect(printing.places.map(placeNumber)).toEqual(['07-252'])
    expect(printing.rows.map(officeName)).not.toContain('Copy Services')
    expect(find('Copy Services').entries.map(officeName)).toContain('Copy Services')
  })
  it('reports service hours at arrival independently of the room or doorway', () => {
    const at = readCampusTime('2026-12-29T15:50')!.getTime()
    const shop = find('07-240').places[0]
    expect(serviceAdvice(offices, shop, at, 5)?.details).toMatch(/15:55.*Open until.*Checked 2026-12-27/)
    expect(serviceAdvice(offices, shop, at, 15)?.details).toMatch(/16:05.*Opens/)
    const status = (date: string) => serviceAdvice(offices, shop, readCampusTime(date + 'T10:00')!.getTime())?.details
    expect(status('2026-12-26')).toMatch(/unconfirmed/)
    expect(status('2027-12-27')).toMatch(/Listed service hours/)
    expect(status('2027-12-28')).toMatch(/unconfirmed.*Last checked 2026-12-27/)
    expect(serviceAdvice(offices, find('05-161').places[0], at, 5)).toMatchObject({
      name: expect.stringContaining('Medical Clinic'),
      destination: 'Medical Clinic · 05-161',
      url: 'https://www.unbc.ca/medical-clinic',
      details: expect.stringContaining('unconfirmed'),
    })
    expect(serviceAdvice(offices, find('10-2014').places[0], at)).toBeUndefined()
  })
  it('does not turn an unknown code or hidden stair into a route', () => {
    for (const query of ['99-313', 'Room 99-313', '07-24O', '07-S101', '04-124']) {
      expect(find(query).places, query).toEqual([])
    }
  })
})
