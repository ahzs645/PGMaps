import { describe, expect, it } from 'vitest'
import { wrap } from './floorOverlay'
import {
  chooseLabels,
  distanceTo,
  mapScale,
  roomLabel,
  showsFrom,
  visitorLabels,
  type LabelCandidate,
} from './roomLabels'

describe('which rooms are named', () => {
  it('ranks what a visitor looks for over what the building needs', () => {
    expect(roomLabel('07-240', 'Bookstore')).toEqual({ rank: 'landmark', text: 'Bookstore' })
    expect(roomLabel('07-212', 'Lecture Theatre')).toEqual({ rank: 'landmark', text: 'Lecture theatre\n07-212' })
    expect(roomLabel('05-101', 'H,C All Gender')).toEqual({ rank: 'amenity', text: 'WC' })
    expect(roomLabel('04-133', 'GIS Lab')).toEqual({ rank: 'detail', text: 'GIS Lab' })
    expect(roomLabel('07-101', 'Student Lounge').rank).toBe('room')
    for (const name of ['Corridor', 'Vesibule', 'Janitor,Mech', 'Stair 4', 'Electrical Vault', 'Hallway', ''])
      expect(roomLabel('1', name).rank).toBe('never')
  })

  it('uses the number where the name says nothing new', () => {
    expect(roomLabel('05-158', 'Classroom')).toEqual({ rank: 'room', text: '05-158' })
    for (const name of ['Office', 'Chem Storage & Spill Kits', 'Lab Storage'])
      expect(roomLabel('10-1', name)).toEqual({ rank: 'number', text: '10-1' })
    // An unknown name may be a person's.
    expect(roomLabel('10-1', 'Someone Else')).toEqual({ rank: 'number', text: '10-1' })
  })

  it('keeps every place on a list already made for visitors', () => {
    expect(roomLabel('14-104', 'Field house', true)).toEqual({ rank: 'landmark', text: 'Field house' })
    expect(roomLabel('11-203', 'Office entrance', true)).toEqual({ rank: 'detail', text: '11-203' })
  })

  it('breaks a long name once', () => {
    expect(wrap('Mathmatical Academic Centre for Excellence')).toEqual([
      'Mathmatical Academic',
      'Centre for Excellence',
    ])
  })
})

describe('which labels are drawn', () => {
  const label = (rank: LabelCandidate['rank'], text: string, x: number, y: number, shown = false) => ({
    rank,
    text,
    x,
    y,
    width: 60,
    height: 14,
    shown,
  })

  it('brings kinds in one after another as the map comes closer', () => {
    const all = (['landmark', 'amenity', 'room', 'detail', 'number', 'never'] as const).map((rank, i) =>
      label(rank, rank, i * 300, 0),
    )
    const count = (zoom: number) => chooseLabels(all, mapScale(zoom, 53.89)).length
    expect([16.8, 18, 18.6, 19, 20].map(count)).toEqual([1, 2, 3, 4, 5])
    expect(showsFrom.never).toBe(Infinity)
  })

  it('gives a crowded spot to the landmark, whatever the order', () => {
    expect(chooseLabels([label('number', '07-1', 0, 0), label('landmark', 'Agora', 20, 5)], 20)).toEqual([1])
    expect(chooseLabels([label('landmark', 'Agora', 0, 0)], 20, [{ x0: -5, y0: -5, x1: 5, y1: 5 }])).toEqual([])
    // A lift just beside it is no reason to leave it out.
    expect(chooseLabels([label('landmark', 'Agora', 0, 0)], 20, [{ x0: 33, y0: -14, x1: 61, y1: 14 }])).toEqual([0])
  })

  it('says the same name once for a department', () => {
    const labs = [0, 100, 400].map((x) => label('detail', 'Chem Lab', x, 0))
    expect(chooseLabels(labs, 20)).toEqual([0, 2])
  })

  it('does not swap a label for its neighbour while the map moves', () => {
    const pair = (second: boolean) => [label('room', 'A', 0, 0), label('room', 'B', 50, 0, second)]
    expect(chooseLabels(pair(false), 20)).toEqual([0])
    expect(chooseLabels(pair(true), 20)).toEqual([1])
  })

  it('gives the visitor the same names and keeps to a walk on show', () => {
    const rooms = new Map([
      ['07-240', 'Bookstore'],
      ['07-150', 'Corridor'],
    ])
    const rules = visitorLabels((_: string, number) => rooms.get(number))
    expect(rules.name('1', '07-240')).toMatchObject({ rank: 'landmark', text: 'Bookstore' })
    expect(rules.name('1', '07-150')).toBeUndefined()
    const labels = [
      { ...label('room', 'Far', 0, 0), fromRoute: 30 },
      { ...label('landmark', 'Agora', 300, 0), fromRoute: 30 },
      { ...label('room', 'Near', 600, 0), fromRoute: 4 },
      label('room', 'No walk', 900, 0),
    ]
    expect(rules.choose(labels, 20, [])).toEqual([1, 2, 3])
  })

  it('measures how far a room is from a route', () => {
    const line = [
      [0, 0],
      [10, 0],
      [10, 10],
    ]
    expect(distanceTo(line, 5, 3)).toBeCloseTo(3)
    expect(distanceTo(line, 14, 13)).toBeCloseTo(5)
    expect(distanceTo([], 0, 0)).toBe(Infinity)
  })
})
