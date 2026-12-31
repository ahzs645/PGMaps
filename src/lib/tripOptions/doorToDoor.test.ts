import { describe, expect, it } from 'vitest'
import { doorToDoorUrl, readDoorToDoor, wayDraft, zoneOf } from './doorToDoor'
import type { LngLat } from './model'

const HERE: LngLat = [139.767, 35.681]
const THERE: LngLat = [139.796, 35.714]
const asked = (url: string) => new URL(url).searchParams.get('time')

const stop = (name: string, tz = 'Asia/Tokyo') => ({ name, tz })
const leg = (mode: string, minutes: number, start: string, end: string, more: object = {}) => ({
  mode,
  duration: minutes * 60,
  startTime: `2027-01-05T${start}:00Z`,
  endTime: `2027-01-05T${end}:00Z`,
  from: stop('A'),
  to: stop('B'),
  ...more,
})
const way = (minutes: number, start: string, end: string, legs: object[]) => ({
  duration: minutes * 60,
  startTime: `2027-01-05T${start}:00Z`,
  endTime: `2027-01-05T${end}:00Z`,
  legs,
})

describe('door to door by the timetable', () => {
  it('asks for the time on the clock there', () => {
    expect(asked(doorToDoorUrl(HERE, THERE, '2027-01-05', '10:00'))).toBe('2027-01-05T01:00:00.000Z')
    // Where the clock is not the sun's, the answer says so and the second question is right.
    const seoul: LngLat = [126.98, 37.55]
    expect(asked(doorToDoorUrl(seoul, seoul, '2027-01-05', '10:00'))).toBe('2027-01-05T02:00:00.000Z')
    const answer = {
      itineraries: [way(5, '02:00', '02:05', [leg('BUS', 5, '02:00', '02:05', { from: stop('A', 'Asia/Seoul') })])],
    }
    expect(zoneOf(answer, seoul)).toEqual({ zone: 'Asia/Seoul', guessedWrong: true })
    expect(asked(doorToDoorUrl(seoul, seoul, '2027-01-05', '10:00', 'Asia/Seoul'))).toBe('2027-01-05T01:00:00.000Z')
    expect(() => doorToDoorUrl(HERE, THERE, '', '10:00')).toThrow('Choose a day')
  })

  it('reads the ways, quickest first, each once and in words a person knows', () => {
    const metro = { displayName: '7220811', agencyName: 'Osaka Metro', routeColor: 'e5171f' }
    const ride = (start: string, end: string) => [
      leg('WALK', 4, start, start),
      leg('SUBWAY', 8, start, end, metro),
      leg('WALK', 3, end, end),
    ]
    const answer = {
      itineraries: [
        way(20, '01:04', '01:24', ride('01:08', '01:16')),
        way(17, '01:10', '01:27', ride('01:14', '01:22')),
        way(40, '01:00', '01:40', [leg('WALK', 40, '01:00', '01:40')]),
      ],
    }
    const found = readDoorToDoor(answer, 'Asia/Tokyo')
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ minutes: 17, leaves: '10:10', arrives: '10:27' })
    expect(found[0].legs[1]).toMatchObject({ name: 'Osaka Metro', colour: '#e5171f', vehicle: 'train' })
    expect(wayDraft(found[0], 'a', 'b', '2027-01-05')).toMatchObject({
      title: 'Osaka Metro',
      minutes: 17,
      walk: 7,
      wait: 2,
      vehicle: 'train',
      note: '10:14 Osaka Metro, A to B. Found on Transitous for 2027-01-05.',
    })
    const local = {
      displayName: '8135630',
      agencyName: '京都市交通局',
      headsign: 'BIWAKO-HAMAOTSU',
      to: stop('NIJOJOMAE'),
    }
    const [there] = readDoorToDoor(
      { itineraries: [way(6, '01:00', '01:06', [leg('REGIONAL_RAIL', 6, '01:00', '01:06', local)])] },
      'Asia/Tokyo',
    )
    expect(there.legs[0]).toMatchObject({ name: 'Train to Biwako-Hamaotsu', to: 'Nijojomae' })
    expect(readDoorToDoor('<html>', 'Asia/Tokyo')).toEqual([])
  })
})
