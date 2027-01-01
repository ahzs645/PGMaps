import { describe, expect, it, vi } from 'vitest'
import { noAccess, type AccessRules } from '../accessFiles'
import type { CampusMark } from '../campusMarks'
import type { Marks } from '../marksDraft'
import { accessChecks, accessSelection, searchAccess, type AccessContext } from './accessPart'
import { placeChecks, placeSelection, searchPlaces, type PlaceContext } from './placePart'

const kit: CampusMark = {
  id: 'kit',
  kind: 'first-aid',
  name: 'Kit by the stairs',
  floor: '2',
  building: '06',
  at: [10, 20],
}
const muster: CampusMark = { id: 'm', kind: 'assembly-point', name: '', floor: 'outdoors', at: [-122.81, 53.89] }
const places = (more: Partial<PlaceContext> = {}) => {
  let marks: Marks = [kit, muster]
  const own = {
    marks,
    problems: [],
    modelRooms: [],
    act: vi.fn<PlaceContext['act']>(({ edit }) => void (marks = edit(marks))),
    choose: vi.fn(),
    onShow: vi.fn(),
    goTo: vi.fn(),
    ...more,
  }
  return { own, now: () => marks }
}

describe('places in the editor', () => {
  it('finds one by its name, what it is and other words for it', () => {
    const { own } = places()
    for (const query of ['kit', 'first aid']) expect(searchPlaces(own, query).map(({ id }) => id)).toEqual(['kit'])
    const [found] = searchPlaces(own, 'muster')
    expect(found).toMatchObject({ kind: 'Places', detail: 'Outdoors' })
    found.open()
    expect(own.goTo).toHaveBeenCalledWith('places')
    expect(own.choose).toHaveBeenCalledWith(muster)
  })
  it('keeps what stops a save apart from what is only worth a look', () => {
    const problems = [
      { id: 'kit', message: 'It has no name.', fix: true as const },
      { id: 'm', message: 'Nobody has checked it since 2020-01-01.' },
    ]
    const [wrong, look] = placeChecks(places({ problems }).own).map((check) => [...check.run()])
    expect(wrong.map((p) => p!.message)).toEqual([problems[0].message])
    expect(look.map((p) => p!.name)).toHaveLength(1)
  })
  it('moves by metres and removes, for the keys', () => {
    const { own, now } = places({ chosen: 'kit' })
    const chosen = placeSelection(own)!
    expect(chosen.spot?.()?.floor).toEqual({ storey: '2', metres: [10, 20] })
    chosen.nudge!(0, 2)
    const [x, z] = now()[0].at
    expect(Math.hypot(x - 10, z - 20)).toBeCloseTo(2, 1)
    expect(vi.mocked(own.act).mock.calls[0][0].field).toBe('nudge kit')
    chosen.remove!()
    expect(now()).toEqual([muster])
    expect(placeSelection(places().own)).toBeUndefined()
  })
})

const rules: AccessRules = {
  ...noAccess,
  doors: [{ id: 'east', name: 'the door by 05-185', at: { door: 7 }, closed: { reason: 'Repairs', to: '2026-12-01' } }],
  areas: [
    {
      id: 'hall',
      name: 'North hall',
      floor: '1',
      mode: 'closed',
      to: '2026-12-31',
      ring: [
        [0, 0],
        [4, 0],
        [4, 2],
        [0, 2],
      ],
    },
  ],
}
const access = (more: Partial<AccessContext> = {}) => ({
  rules,
  problems: [],
  tool: { part: 'doors' as const },
  act: vi.fn<AccessContext['act']>(),
  choose: vi.fn(),
  goTo: vi.fn(),
  now: () => new Date('2026-12-24T20:00:00Z'),
  ...more,
})

describe('access in the editor', () => {
  it('finds what has a rule, and goes to it by where it is', () => {
    const own = access()
    const [door] = searchAccess(own, '05-185')
    expect(door).toMatchObject({ kind: 'Door times', name: 'The door by 05-185' })
    door.open()
    expect(own.choose).toHaveBeenCalledWith({ part: 'doors', draw: undefined, chosen: 'door:7', show: true })
    expect(searchAccess(own, 'blocked')[0]).toMatchObject({ kind: 'Areas', name: 'North hall' })
  })
  it('finds doors without a rule once it knows where they are', () => {
    const spot = {
      place: { door: 9 },
      kind: 'inside' as const,
      name: '',
      floor: '2' as const,
      at: [0, 0] as [number, number],
    }
    const spots = new Map([['door:9', { ...spot, key: 'door:9', label: 'Door by 06-240' }]])
    expect(searchAccess(access({ places: { spots, climbs: [] } }), '06-240').map((i) => i.kind)).toEqual([
      'Doors inside',
    ])
  })
  it('lists a closing whose last day has passed, and not one that runs on', () => {
    const over = accessChecks(access()).find(({ id }) => id === 'access-over')!
    expect([...over.run()].map((p) => p!.name)).toEqual(['The door by 05-185'])
  })
  it('gives a door back to everyone, and leaves the keys to a line being drawn', () => {
    const own = access({ tool: { part: 'doors', chosen: 'door:7' } })
    accessSelection(own)!.remove!()
    expect(vi.mocked(own.act).mock.calls[0][0].edit(rules).doors).toEqual([])
    const draw = { how: 'corners' as const, corners: [] }
    expect(accessSelection(access({ tool: { part: 'areas', chosen: 'hall', draw } }))).toBeUndefined()
    expect(accessSelection(access({ tool: { part: 'areas', chosen: 'hall' } }))!.spot?.()?.floor?.metres).toEqual([
      2, 1,
    ])
  })
})
