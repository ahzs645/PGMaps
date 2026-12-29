import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { visitorDirectory } from '../../../scripts/indoor-maps/directory/rooms.mjs'
import type { Campus, Place } from './campus'
import type { CampusMapData } from './campusJourney'
import { isBetween, isPassage, isPoint, withoutHiddenPlaces } from './hiddenPlaces'
import { withLowerFloors } from './lowerFloors'
import { modelRooms } from './modelNumbers'
import { searchMapPlaces } from './placeSearch'
import { roomLabel } from './roomLabels'
import { withRoomNames } from './roomNames'
import { readPlace, readRoute } from './routeLink'
import { graph } from './visitorNetwork.testing'
import visitor from './visitor.json'
import { createWalking } from './walking'

const read = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
const packaged = (await visitorDirectory()) as Campus
const listed = graph.places.flatMap(({ key }) => packaged.directory.get(key) ?? [])
const network = createWalking(read('./trails.json'), read('./campus-paths.json'), read('./approaches.json'))
const connected = withRoomNames(withoutHiddenPlaces(withLowerFloors(packaged)))
const campus: CampusMapData & { modelRooms: ReturnType<typeof modelRooms> } = {
  ...connected,
  network,
  modelRooms: modelRooms(read('./model-numbers.json'), visitor.sha256, connected.directory),
}
const said = ({ name, description }: Place) => name + ' ' + description
/** Words of whoever drew the network, not of anyone who walks it. */
const internal =
  /\b(native|landing|approach|junction|threshold|nodes?|connector|former|unnamed|unknown|dummy|temp|test|todo|tbd|level change|\d{5,})\b/i

describe('the places nobody looks for', () => {
  it('reads the whole directory, and every place left in it is a numbered room with a word for what it is', () => {
    expect(new Set(listed.map(({ key }) => key)).size).toBe(packaged.directory.count)
    // A new end of a ramp, a node or an odd word from the drawings fails here. Add it to `hiddenPlaces.ts`.
    const shown = listed.filter((place) => !isPoint(place)).map((place) => campus.directory.get(place.key)!)
    expect(shown.filter(({ name }) => !/^\d\d-[A-Z]?\d+[A-Z]?(-\d+|,\d+)?$/.test(name)).map(said)).toEqual([])
    expect(shown.filter((place) => internal.test(said(place)) || !place.description).map(said)).toEqual([])
    expect(listed.filter(isPoint)).toHaveLength(11)
    // The lower floors' own places come on top.
    const lower = withLowerFloors(packaged).directory.count - packaged.directory.count
    expect(campus.directory.count).toBe(listed.length - 11 + lower)
  })

  it('finds none of them by a word, and a passage only by its number', () => {
    const queries = ['native', 'ramp', 'landing', 'approach', 'upper', 'unnamed', 'former', 'comm', 'corridor', 'link']
    for (const query of [...queries, 'mech', 'elect', 'hallway', 'utilidor', 'bridge', 'vestibule']) {
      const found = searchMapPlaces(campus, query).flatMap((item) => {
        if ('key' in item) return [item]
        expect(isPassage({ description: item.name }), query + ' ' + item.name).toBe(false)
        return []
      })
      expect(found.filter((place) => isPoint(place) || internal.test(said(place))).map(said), query).toEqual([])
      const passages = found.filter((place) => isPassage(place) && !['07-100', '08-156'].includes(place.name))
      expect(passages.map(said), query).toEqual([])
    }
    for (const { name, description, floor } of listed.filter((place) => isPassage(place) && !isPoint(place))) {
      const number = name.split(' · ')[0]
      expect(campus.directory.pick(number, floor)?.name, description).toBe(number)
    }
    expect(searchMapPlaces(campus, '05-105')).toMatchObject([{ name: '05-105', description: 'Comm' }])
    expect(campus.directory.search('10-1513')).toEqual([])
  })

  it('still finds the rooms, washrooms and shops', () => {
    for (const [query, name] of [
      ['bookstore', '07-240'],
      ['agora', '08-155'],
      ['common area', '10-4504'],
      ['winter garden', '07-216'],
      ['07-203', '07-203'],
    ])
      expect(campus.directory.search(query).map((place) => place.name)).toContain(name)
    expect(campus.directory.search('washroom')).toHaveLength(8)
    expect(campus.directory.search('office', 50)).toHaveLength(50)
  })

  it('takes no tap and writes no label for them', () => {
    for (const { name, description, floor } of listed.filter(isPoint)) {
      if (!/^\d/.test(name)) expect(campus.directory.pick(description, floor)).toBeUndefined()
      const words = campus.directory.pick(name, floor) ? description : ''
      expect(roomLabel(name, words).rank, name).toBe('never')
    }
    expect(roomLabel('04-403A', campus.directory.pick('04-403A', '4')!.description).rank).toBe('never')
  })

  it('has no lobby before the Canfor Theatre, and still has the others', () => {
    expect(campus.directory.pick('06-214', '2')).toBeUndefined()
    expect(searchMapPlaces(campus, '06-214')).toEqual([])
    const lobbies = campus.directory.search('lobby', 50).map(({ name }) => name)
    expect(lobbies).toContain('06-301')
    expect(lobbies).not.toContain('06-214')
    expect(readPlace(campus, '?room=06-214&floor=2')).toMatchObject({ room: { name: '06-213' } })
  })

  it('opens an old link to one at the listed place beside it', () => {
    for (const point of listed.filter(isPoint)) {
      const at = campus.directory.get(point.key)!
      expect(campus.directory.pick(at.name, at.floor)?.key).toBe(at.key)
      expect(isPoint(at)).toBe(false)
      // The two points of one long hall are further apart than a ramp's end is from its corridor.
      const metres = Math.hypot(at.local[0] - point.local[0], at.local[1] - point.local[1])
      expect(metres, point.name).toBeLessThan(at.name === '07-203' ? 30 : 10)
      const query = new URLSearchParams({ room: point.name, floor: point.floor })
      expect(readPlace(campus, '?' + query), point.name).toMatchObject({ room: { key: at.key } })
      const trip = readRoute(campus, '?' + new URLSearchParams({ from: '07-240', to: point.key }))
      expect(trip?.to).toEqual(at)
    }
    const ramp = '?floor=1&room=' + encodeURIComponent('Native ramp upper landing · Floor 1 · Building 08')
    expect(readPlace(campus, ramp)).toMatchObject({ room: { name: '08-S101', building: '08' } })
    expect(readPlace(campus, '?room=Native+ramp+upper+landing')).toMatchObject({ room: { floor: '1' } })
    expect(readPlace(campus, '?room=nothing+here&floor=1')).toBeUndefined()
  })

  it('leaves the stretches between places out of the search until one is typed whole', () => {
    const names = (query: string) => searchMapPlaces(campus, query).map(({ name }) => name)
    for (const word of ['approach', 'sidewalk', 'connector', 'crossing'])
      expect(names(word).filter(isBetween), word).toEqual([])
    expect(names('neyoh')).toContain('Neyoh Residence · office door')
    expect(names('neyoh')).not.toContain('Neyoh Residence · south approach')
    expect(names('Neyoh Residence · south approach')).toContain('Neyoh Residence · south approach')
  })
})
