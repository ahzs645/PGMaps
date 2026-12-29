import { describe, expect, it } from 'vitest'
import { SITE_CONFIG } from '../../lib/siteConfig'
import { INDOOR_PATH } from './path'
import { readPlace, readSign } from './routeLink'
import { obstacle, reviewNote, spokenCue } from './routeHelp'
import { tripGuide } from './tripGuide'
import { campus, room, view, worker } from './visitorNetwork.testing'
import { visitorTrip } from './visitorTrip'
import { visitChange } from './visitChange'
import { shippedRules } from './shippedRules'

const site = SITE_CONFIG.origin + INDOOR_PATH
const current = { ...campus, floors: ['B', '1', '2', '3', '4'] as typeof campus.floors }
const go = (from: string, to: string) =>
  visitorTrip(
    { from: room(from), to: room(to), campus, view, worker, rules: shippedRules, profile: 'walk', outside: false },
    new AbortController().signal,
  )
describe('manual recovery, without location permission', () => {
  it.each(['06-201', '6 201', site + '/?from=06-201&floor=2', '?room=06-201&floor=2'])(
    'reads the same door from %s',
    (value) => {
      expect(readSign(current, value)).toMatchObject({
        from: { name: '06-201', floor: '2' },
        label: '06-201 · Floor 2',
      })
    },
  )
  it('checks named facility levels against the published sign and keeps the number once', () => {
    const from = readSign(current, '?from=14-142&floor=14-1')
    expect(from.from).toMatchObject({ id: '14-142', level: '14-1' })
    expect(from.label).toMatch(/14-142.*Lower/)
    expect(from.label.match(/14-142/g)).toHaveLength(1)
  })
  it.each([
    '?from=14-142&floor=14-2',
    '?from=14-142&floor=1',
    '?from=P01&floor=14-1',
    '04-313',
    '04-124',
    '07-S101',
    '07-24O',
    '?room=06-201&floor=1',
    '?from=06-201&to=07-240',
    '?from=06-201&profile=walk',
    '?room=06-201&from=P01',
    '?from=P01&from=P01',
    site + '/stats?room=06-201',
    'https://example.org/?from=06-201',
    '?venue=other&from=P01',
  ])('rejects a misleading or unusable sign %s', (text) => {
    expect(() => readSign(current, text)).toThrow()
  })
  it('rejects the same wrong landing whether it opens a new walk or changes an active one', () => {
    const map = { ...current, modelRooms: [] }
    for (const query of [
      '?from=06-201&floor=1',
      '?room=06-201&floor=1',
      '?from=14-142&floor=14-2',
      '?from=06-201&floor=2&floor=1',
      '?from=06-201&room=07-240',
      '?from=P01&floor=1',
    ]) {
      expect(readPlace(map, query), query).toBeUndefined()
      expect(() => readSign(map, query), query).toThrow()
    }
    expect(readPlace(map, '?from=06-201&floor=2')).toEqual({ from: room('06-201') })
  })
  it('keeps a separate proposal until confirmed and never returns to a completed stop', () => {
    const resolve = (raw: string) => readSign(current, raw)
    const input = {
      from: room('10-2014'),
      to: room('07-240'),
      excluded: ['05-165'],
      stop: room('06-201').key,
      closed: [{ lift: 'Lift 10 West' }],
    }
    const unchanged = structuredClone(input)
    expect(() => visitChange(input, '07-240', resolve)).toThrow('your destination')
    expect(() => visitChange(input, '04-313', resolve)).toThrow('verified starting point')
    expect(visitChange(input, '06-201', resolve)).toMatchObject({ stop: undefined, from: room('06-201') })
    expect(visitChange(input, { door: '05-165' }, resolve).excluded).toEqual(['05-165'])
    expect(visitChange(input, { door: '06-201' }, resolve).excluded).toEqual(['05-165', '06-201'])
    expect(visitChange(input, { lift: 'Lift 10 East' }, resolve).closed).toEqual([
      { lift: 'Lift 10 West' },
      { lift: 'Lift 10 East', local: true },
    ])
    expect(visitChange(input, { washroom: true }, resolve).stop).toBe('washroom')
    expect(input).toEqual(unchanged)
  })
  it('names the two floors on a real transfer and leaves the full journey out of a note', async () => {
    const trip = await go('10-2014', '10-3012')
    const guide = tripGuide(trip.steps, trip.floors)
    const i = guide.findIndex((step) => step.move === 'lift')
    expect(guide[i]).toMatchObject({ transition: 'Floor 2 → Floor 3', lift: 'Lift 10 West' })
    expect(guide[i].landings).toEqual([
      { level: '2', label: 'Floor 2' },
      { level: '3', label: 'Floor 3' },
    ])
    expect(trip.floors.steps[i]?.arrival?.points[0]).toEqual(trip.floors.steps[i + 1]?.points[0])
    expect(obstacle(guide[i])).toEqual({ lift: 'Lift 10 West' })
    expect(spokenCue(guide, i)).toContain('Floor 2 to Floor 3')
    expect(reviewNote(guide[i], 'Blocked')).not.toMatch(/2014|3012|from=|to=/)
  })
  it('separates the two sides of a door and names its revision', () => {
    const [enter, exit] = tripGuide(
      (['Enter', 'Exit'] as const).map((direction) => ({
        message: '',
        crossing: { direction, room: '06-201', floor: '2', building: 'Conference Centre' },
      })),
    )
    expect(reviewNote(enter, 'Missing sign')).toMatch(/Door 06-201 · Entering/)
    expect(reviewNote(exit, 'Blocked')).toMatch(/UNBC · [a-f0-9]{12}\nBlocked\nDoor 06-201 · Leaving/)
  })
})
