import { expect, it } from 'vitest'
import { visitorDirectory } from '../../../scripts/indoor-maps/directory/rooms.mjs'
import type { Campus } from './campus'
import { withoutHiddenPlaces } from './hiddenPlaces'
import { withRoomNames } from './roomNames'
import { campus as network, room, view, worker } from './visitorNetwork.testing'
import { visitorTrip, type VisitRequest } from './visitorTrip'
import { shippedRules } from './shippedRules'
import { readRoute, routeParams } from './routeLink'
import { offerStop, remainingStop } from './routeHelp'

const data = withRoomNames(withoutHiddenPlaces((await visitorDirectory()) as Campus))
const campus = { ...network, directory: data.directory, floors: data.floors }
const from = room('07-240'),
  to = room('10-1060')
const walk = (more: Partial<VisitRequest> = {}) =>
  visitorTrip(
    {
      campus,
      view,
      worker,
      rules: shippedRules,
      from,
      to,
      outside: false,
      profile: 'walk',
      ...more,
    },
    new AbortController().signal,
  )
it('offers a stop from the confirmed start only', () => {
  expect(offerStop(from, to, false, 0)).toBe(true)
  expect(offerStop(from, to, false, 1)).toBe(false)
  expect(offerStop(from, to, true)).toBe(false)
})
it('measures both walks to a mapped washroom, resumes the same stop and restores the direct route', async () => {
  const direct = await walk()
  const via = await walk({ stop: 'washroom' })
  expect(via.stop).toBeDefined()
  const stop = via.stop!
  expect(remainingStop(stop, 0)).toBe(stop.key)
  expect(remainingStop(stop, stop.index)).toBeUndefined()
  expect(remainingStop(stop, stop.index + 1)).toBeUndefined()
  const place = campus.directory.get(stop.key)!
  expect(place.description).toMatch(/washroom/i)
  expect(stop.extra).toBeCloseTo(via.metres - direct.metres, 1)
  expect(via.metres).toBeCloseTo((await walk({ to: place })).metres + (await walk({ from: place })).metres, 1)
  expect(via.steps[stop.index].message).toContain(stop.name)
  expect(via.floors.steps).toHaveLength(via.steps.length)
  const link = routeParams('', { from, to, profile: 'walk', via: false, excluded: new Set(), stop: stop.key })
  const saved = readRoute(campus, '?' + link)!
  expect(saved.stop).toBe(stop.key)
  expect((await walk({ stop: saved.stop })).metres).toBe(via.metres)
  expect(routeParams('?' + link, { ...saved, stop: undefined }).has('stop')).toBe(false)
  expect((await walk()).metres).toBe(direct.metres)
})
it('will not replace a removed or non-washroom stop and will not relax an access requirement', async () => {
  await expect(walk({ stop: room('10-2014').key })).rejects.toThrow('No checked washroom stop')
  await expect(walk({ stop: 'washroom', worker: undefined })).rejects.toThrow('checked walk')
  const via = await walk({ stop: 'washroom', profile: 'nosteps' })
  expect(via.steps.some((step) => /^Take .*stairs/i.test(step.message))).toBe(false)
})
