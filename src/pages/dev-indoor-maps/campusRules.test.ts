import { describe, expect, it } from 'vitest'
import { insideMetres } from './areaShape'
import { areaDates, areasAt, areaState, checkAreas, checkDoors, checkLinks, doorState } from './campusRules'
import { readCampusTime } from './openHours'

const at = (text: string) => readCampusTime(text)!
const messages = ({ problems }: { problems: { message: string }[] }) => problems.map((p) => p.message)
const link = { id: 'a', name: 'the side door', floor: '4', from: [1, 2], to: [3, 4] }
const door = { id: 'a', name: 'the side door', at: { room: '03-3030' }, access: 'fob' }
const area = {
  id: 'a',
  name: 'the works',
  floor: '2',
  ring: [
    [0, 0],
    [4, 0],
    [4, 4],
  ],
  mode: 'closed',
}

describe('the files', () => {
  it('keep the good items and say what is wrong with each of the others', () => {
    const { items, problems } = checkLinks({
      version: 1,
      links: [link, { ...link }, { ...link, id: 'b', floor: '5' }, { ...link, id: 'c', to: [1, 2] }, 'x'],
    })
    expect(items).toEqual([link])
    expect(problems).toEqual([
      { item: 1, id: 'a', message: 'Another item is also called "a".' },
      { item: 2, id: 'b', message: 'The floor must be B, 1, 2, 3 or 4.' },
      { item: 3, id: 'c', message: 'Its two ends are at the same place.' },
      { item: 4, message: 'It must be an object.' },
    ])
    expect(checkLinks({ version: 2, links: [] }).problems).toEqual([
      { item: -1, message: 'The file must say "version": 1.' },
    ])
    expect(checkLinks([]).problems[0].item).toBe(-1)
  })
  it.each([
    [{ ...door, access: undefined }, /needs hours, or an access/],
    [{ ...door, access: 'open' }, /"locked", "fob" or "emergency"/],
    [{ ...door, at: { link: 'gone' } }, /no link called "gone"/],
    [{ ...door, at: { door: '7' } }, /must be its number/],
    [{ ...door, at: {} }, /Say which door/],
    [{ ...door, access: 'emergency', hours: { week: {} } }, /no hours/],
    [{ ...door, hours: { week: { mon: [['9', '10']] } } }, /Monday/],
    [{ ...door, hour: {} }, /"hour" is not something/],
  ])('refuse the door %j', (row, message) => {
    const read = checkDoors({ version: 1, doors: [door, { ...row, id: 'b' }] }, [link])
    expect(read.items).toHaveLength(1)
    expect(messages(read)).toEqual([expect.stringMatching(message)])
  })
  it.each([
    [
      {
        ...area,
        ring: [
          [0, 0],
          [1, 1],
          [0, 0],
        ],
      },
      /three corners/,
    ],
    [
      {
        ...area,
        ring: [
          [0, 0],
          [4, 4],
          [4, 0],
          [0, 4],
        ],
      },
      /cross each other/,
    ],
    [{ ...area, floor: 'outdoors' }, /longitude and latitude/],
    [{ ...area, mode: 'shut' }, /"closed" or "avoid"/],
    [{ ...area, from: '2026-07-02', to: '2026-07-01' }, /ends before/],
    [{ ...area, to: '2026-07-01T8:00' }, /to time must be like/],
    [{ ...area, name: ' ' }, /name/],
  ])('refuse the area %j', (row, message) => {
    expect(messages(checkAreas({ version: 1, areas: [row] }))).toEqual([expect.stringMatching(message)])
  })
  it('read a fence round an area outdoors, and refuse one that cannot be built', () => {
    const outdoors = {
      ...area,
      floor: 'outdoors',
      ring: [
        [-122.81, 53.89],
        [-122.809, 53.89],
        [-122.809, 53.891],
      ],
    }
    const fence = { kind: 'mesh', height: 2.4, gates: [{ at: [-122.8095, 53.89], width: 6 }] }
    const read = (row: object) => checkAreas({ version: 1, areas: [row] })
    expect(read({ ...outdoors, fence }).items[0].fence).toEqual(fence)
    expect(read({ ...outdoors, mode: 'open', fence }).problems).toEqual([])
    for (const [row, message] of [
      [{ ...outdoors, mode: 'open' }, /"open" with a fence/],
      [{ ...area, fence }, /Only an area outdoors/],
      [{ ...outdoors, fence: { ...fence, kind: 'hedge' } }, /"mesh", "rails"/],
      [{ ...outdoors, fence: { ...fence, height: 20 } }, /metres high/],
      [{ ...outdoors, fence: { ...fence, gates: [{ at: [1], width: 6 }] } }, /middle of a gate/],
      [{ ...outdoors, fence: { ...fence, gates: [{ ...fence.gates[0], width: 0 }] } }, /metres wide/],
      [{ ...outdoors, fence: { ...fence, colour: 'red' } }, /"colour"/],
    ] as const)
      expect(messages(read(row)), JSON.stringify(row)).toEqual([expect.stringMatching(message)])
    // One that is only fenced turns nobody away.
    const rules = (mode: string) => ({ links: [], doors: [], areas: read({ ...outdoors, mode, fence }).items })
    expect(areasAt(rules('open'), at('2026-07-01T12:00'))).toEqual([])
    expect(areasAt(rules('closed'), at('2026-07-01T12:00'))).toHaveLength(1)
  })
  it('drop a repeated first corner', () => {
    const [read] = checkAreas({ version: 1, areas: [{ ...area, ring: [...area.ring, [0, 0]] }] }).items
    expect(read.ring).toHaveLength(3)
  })
})

describe('what holds at a time', () => {
  const hours = { week: { tue: [['07:00', '22:00'] as [string, string]] } }
  it('is what a door is', () => {
    expect(doorState({ hours }, at('2026-07-14T06:00'))).toEqual({
      open: false,
      why: 'locked',
      until: at('2026-07-14T07:00'),
    })
    expect(doorState({ hours, access: 'fob' }, at('2026-07-14T23:00'))).toMatchObject({ open: false, why: 'fob' })
    expect(doorState({ hours }, at('2026-07-14T07:00'))).toEqual({ open: true, until: at('2026-07-14T22:00') })
    expect(doorState({ access: 'locked' }, at('2026-07-14T07:00'))).toEqual({ open: false, why: 'locked' })
    expect(doorState({ access: 'emergency' }, at('2026-07-14T07:00'))).toEqual({ open: false, why: 'emergency' })
  })
  it('is whether an area is blocked off, and until when', () => {
    expect(areaState({}, at('2026-07-14T07:00'))).toEqual({ on: true })
    expect(areaState({ to: '2026-07-14' }, at('2026-07-14T23:59'))).toEqual({ on: true, until: at('2026-07-15T00:00') })
    expect(areaState({ to: '2026-07-20', hours }, at('2026-07-14T08:00'))).toEqual({
      on: true,
      until: at('2026-07-14T22:00'),
    })
    expect(areaState({ to: '2026-07-20', hours }, at('2026-07-15T08:00'))).toEqual({ on: false })
  })
  it('is said in dates', () => {
    expect(areaDates({ from: '2026-07-14', to: '2026-07-20' })).toBe('14 July to 20 July')
    expect(areaDates({ from: '2026-07-14T08:00' })).toBe('From 14 July at 8:00')
    expect(areaDates({ to: '2026-07-14' })).toBe('Until 14 July')
    expect(areaDates({})).toBeUndefined()
  })
})

describe('how much of a line is inside', () => {
  const ring = [
    [0, 0],
    [4, 0],
    [4, 4],
    [0, 4],
  ]
  it('counts only the part that is', () => {
    expect(
      insideMetres(
        [
          [-2, 2],
          [6, 2],
        ],
        ring,
      ),
    ).toBeCloseTo(4)
    expect(
      insideMetres(
        [
          [1, 1],
          [2, 1],
          [2, 9],
        ],
        ring,
      ),
    ).toBeCloseTo(4)
    expect(
      insideMetres(
        [
          [-1, 5],
          [5, 5],
        ],
        ring,
      ),
    ).toBe(0)
    expect(
      insideMetres(
        [
          [5, -1],
          [5, 5],
        ],
        ring,
      ),
    ).toBe(0)
    expect(insideMetres([[2, 2]], ring)).toBeGreaterThan(0)
    expect(
      insideMetres(
        [
          [2, 2],
          [2, 2],
        ],
        ring,
      ),
    ).toBeGreaterThan(0)
  })
  it('leaves out the notch of a bent area', () => {
    const bent = [
      [0, 0],
      [6, 0],
      [6, 4],
      [4, 4],
      [4, 1],
      [2, 1],
      [2, 4],
      [0, 4],
    ]
    expect(
      insideMetres(
        [
          [-1, 3],
          [7, 3],
        ],
        bent,
      ),
    ).toBeCloseTo(4)
  })
})
