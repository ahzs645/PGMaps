import { describe, expect, it } from 'vitest'
import type { CampusMapData } from './campusJourney'
import { readRoute, routeParams } from './routeLink'
import { campus as network, room } from './visitorNetwork.testing'

const [from, to] = [room('07-231'), room('03-3030')]
const campus = { ...network, floors: [], directory: { get: (id: string) => [from, to].find((p) => p.key === id) } }
const read = (search: string) => readRoute(campus as unknown as CampusMapData, search)
const trip = { from, to, profile: 'walk' as const, via: false, excluded: new Set<string>() }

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
