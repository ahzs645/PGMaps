import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import { readStatsLink, statsFiguresUrl, statsMapUrl, statsParams, type StatsLink } from './campusStatsLink'
import type { RoomStat, StatPlace } from './campusStatsTypes'
import { closestRoom, distanceClasses, placeName, pointOnFloor, roomTint, spreadOf, timeText } from './campusStatsView'
import { venueFrame } from './mapFloors'

const place = (number: string, name: string, storey: StatPlace['storey'] = '1', at: StatPlace['at'] = [0, 0]) => ({
  key: 'rm-' + number,
  number,
  name,
  building: number.slice(0, 2),
  storey,
  at,
})
const stat = (number: string, metres?: number): RoomStat => ({
  room: place(number, 'Office'),
  metres,
  seconds: metres === undefined ? undefined : metres / 2,
})

describe('walking distances in words', () => {
  it('never prints a title that could be a person', () => {
    expect(placeName(place('04-312', 'Alex Example'))).toBe('04-312')
    expect(placeName(place('04-312', 'Alex Example Office'))).toBe('04-312')
    expect(placeName(place('08-103', "Women's washroom"))).toBe("08-103 · Women's washroom")
    expect(placeName(place('07-158', 'Lecture Theatre'))).toBe('07-158 · Lecture theatre')
    expect(placeName(place('14-WC-EAST', 'Washroom · Gymnasium side', '14-2'))).toBe('Washroom · Gymnasium side')
    expect(placeName({ ...place('', 'Lift 04'), number: undefined })).toBe('Lift 04')
  })
  it('counts seconds under a minute and minutes after', () => {
    expect([0, 2.4, 12, 57, 58, 130].map(timeText)).toEqual(['0 s', 'under 5 s', '10 s', '55 s', '1 min', '2 min'])
  })
})

describe('the figures of a set of rooms', () => {
  const rows = [stat('08-101', 10), stat('08-102'), stat('08-103', 30), stat('08-104', 20)]
  it('keeps rooms with no walk out of the distances and counts them', () => {
    const { rooms, missed, median } = spreadOf(rows)
    expect(rooms.map((r) => r.metres)).toEqual([30, 20, 10])
    expect([missed, median]).toEqual([1, 20])
  })
  it('gives the map, its legend and the bars one set of classes', () => {
    const classes = distanceClasses(28, false)
    expect(classes.legend.map((e) => e.label)).toEqual(['Under 10 m', '10–20 m', '20–30 m', '30–40 m', 'Over 40 m'])
    expect(classes.colour(10)).toBe(classes.legend[1].colour)
    expect(classes.colour(1e4)).toBe(classes.legend[4].colour)
    const floor = roomTint(rows, classes).get('1')!
    expect(floor.get('08-103')).toBe(classes.legend[3].colour)
    expect(floor.get('08-102')).toBe(classes.missed)
  })
})

describe('a click on a floor', () => {
  it('finds the floor position under the pointer, not the ground position', () => {
    const frame = venueFrame('main', fitCampus(original))
    // A tilted view: what is higher is drawn further up the screen, and what is further is smaller.
    const [ox, oy] = frame.put(0, 0, 0)
    const project = ([x, y, z = 0]: readonly number[]) => {
      const right = (x - ox) / frame.metre
      const down = (y - oy) / frame.metre
      const w = 1 - down / 500
      return [(right * 8) / w, (down * 6 - (z / frame.metre) * 5) / w] as const
    }
    const at = [-27, -28] as const
    const [x, y] = project(frame.put(...at, 4))
    const found = pointOnFloor(frame, 4, project, { x, y }, frame.at(-20, -20))
    expect(found?.[0]).toBeCloseTo(at[0], 1)
    expect(found?.[1]).toBeCloseTo(at[1], 1)
    // The same spot on the ground is metres away.
    expect(pointOnFloor(frame, 0, project, { x, y }, frame.at(-20, -20))?.[1]).not.toBeCloseTo(at[1], 0)
  })
  it('names a corridor by the closest room on its own floor', () => {
    const rooms = [place('08-101', 'Office', '1', [5, 0]), place('08-201', 'Office', '2', [1, 0])]
    expect(closestRoom(rooms, '1', [0, 0])?.number).toBe('08-101')
    expect(closestRoom(rooms, '3', [0, 0])).toBeUndefined()
  })
})

describe('links between the figures and the map', () => {
  const read = (url: string) => readStatsLink(new URL(url, 'https://example.test').searchParams)
  it.each<StatsLink>([
    { profile: 'walk', colour: 'washroom' },
    { profile: 'nosteps', colour: 'exit', scope: { building: '08', storey: '2' } },
    { profile: 'walk', nearest: 'exit', from: { storey: '14-3', key: '14-306' } },
    { profile: 'walk', nearest: 'lift', from: { storey: 'B', at: [-12.5, 3] } },
    { profile: 'walk', longest: true },
    { profile: 'nosteps', longest: true, scope: { building: '10' } },
  ])('opens the map as it was linked: %j', (link) => {
    expect(read(statsMapUrl(link))).toMatchObject(link)
  })
  it('ignores what it does not know', () => {
    const link = read('?view=stats&floor=9&room=08-101&building=x&nearest=pub&colour=lift')
    expect(link).toEqual({ profile: 'walk', longest: false })
  })
  it('leaves the rest of the address alone and tidies up when closed', () => {
    const open = statsParams('?review=1&view=stats&room=a&floor=2', { profile: 'walk', colour: 'exit' }).toString()
    expect(open).toBe('review=1&view=stats&colour=exit')
    expect(statsParams(open).toString()).toBe('review=1')
    expect(statsParams('?view=trails').toString()).toBe('view=trails')
  })
  it('opens the figures on the same question', () => {
    expect(statsFiguresUrl('washroom', 'walk')).toBe('/dev/indoor-maps/stats')
    expect(statsFiguresUrl('exit', 'nosteps')).toBe('/dev/indoor-maps/stats?nearest=exit&steps=no')
  })
})
