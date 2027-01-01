import { describe, expect, it } from 'vitest'
import type { CampusMapData } from './campusJourney'
import { readStatsLink, statsMapUrl } from './campusStatsLink'
import { readPlace, readRoute, routeParams } from './routeLink'
import { campus as network, room } from './visitorNetwork.testing'

const [from, to] = [room('07-231'), room('03-3030')]
const campus = { ...network, floors: [], directory: { get: (id: string) => [from, to].find((p) => p.key === id) } }
const read = (search: string) => readRoute(campus as unknown as CampusMapData, search)
const trip = { from, to, profile: 'walk' as const, via: false, excluded: new Set<string>() }

describe('links from the campus figures', () => {
  const map = { ...network, floors: [from.floor], modelRooms: [] }
  it.each([
    { key: from.key, storey: from.floor },
    { key: '14-310', storey: '14-3' as const },
  ])('opens walking distances without also opening the room card for $key', (start) => {
    const walk = { from: start, profile: 'nosteps', nearest: 'washroom' } as const
    const url = new URL(statsMapUrl(walk), 'https://example.test')
    expect(readStatsLink(url.searchParams)).toMatchObject(walk)
    expect(readPlace(map, url.search)).toBeUndefined()
    const ordinary = new URLSearchParams({ room: start.key, floor: start.storey })
    expect(readPlace(map, ordinary.toString())).toHaveProperty('room')
  })
})

describe('the time in a link to a trip', () => {
  it('goes out and comes back, and is left out when there is none', () => {
    const link = routeParams('?view=trails', { ...trip, at: '2026-07-14T06:30' })
    expect(link.get('at')).toBe('2026-07-14T06:30')
    expect(read('?' + link)?.at).toBe('2026-07-14T06:30')
    expect(routeParams('?at=2026-07-14T06:30', trip).has('at')).toBe(false)
    expect(routeParams('?at=2026-07-14T06:30').has('at')).toBe(false)
  })
  it('is now when it is not a time', () => {
    for (const at of ['', '&at=', '&at=soon', '&at=2026-02-31T10:00', '&at=2026-07-14'])
      expect(read('?from=' + from.key + '&to=' + to.key + at)).toMatchObject({ from, to })
    for (const at of ['', '&at=', '&at=soon', '&at=2026-02-31T10:00'])
      expect(read('?from=' + from.key + '&to=' + to.key + at)?.at).toBeFalsy()
  })
})
