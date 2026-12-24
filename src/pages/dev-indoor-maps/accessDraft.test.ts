import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  accessChanges,
  accessStep,
  areaSummary,
  changeAccess,
  doorSummary,
  dropItem,
  freshId,
  goodAccess,
  ontoAccess,
  putBackAccess,
  putItem,
  redoAccess,
  ruleAt,
  setTimes,
  startAccess,
  takeAccess,
  tidy,
  undoAccess,
} from './accessDraft'
import {
  accessFiles,
  accessLists,
  accessProblems,
  formatAccess,
  formatList,
  noAccess,
  readAccess,
  type AccessRules,
} from './accessFiles'
import type { AddedLink, ClosedArea } from './campusRules'
import type { Hours } from './openHours'
import { readCampusTime } from './openHours'

// Everything here is made up.
const at = (time: string) => readCampusTime(time)!
const hours: Hours = { week: { mon: [['08:00', '22:00']], tue: [['08:00', '22:00']] } }
const door = (n: number) => ({ place: { door: n }, name: 'the door by ' + n })
const link: AddedLink = { id: 'way', name: 'the way by A', floor: '1', from: [0, 0], to: [1, 0] }
const area: ClosedArea = {
  id: 'hall',
  name: 'A hallway',
  floor: '2',
  ring: [
    [0, 0],
    [2, 0],
    [2, 1],
  ],
  mode: 'closed',
}
const base: AccessRules = { ...noAccess, links: [link], areas: [area] }

describe('the files', () => {
  it('are written as the project has them', () => {
    for (const list of accessLists) {
      const text = readFileSync(new URL('./' + accessFiles[list], import.meta.url), 'utf8')
      expect(formatList(list, readAccess(JSON.parse(text)))).toBe(text)
    }
  })
  it('come back from one file with everything in it, or from one of their own', () => {
    const rules = setTimes(base, [door(1)], { hours, closed: { reason: 'Painting', to: '2027-02-01' } })
    expect(readAccess(JSON.parse(formatAccess(rules)))).toEqual(rules)
    expect(readAccess(JSON.parse(formatList('areas', rules)))).toEqual({ areas: rules.areas })
    expect(takeAccess(rules, { areas: [] })).toEqual({ ...rules, areas: [] })
  })
  it('are refused whole, in words, when something in them is wrong', () => {
    expect(() => readAccess({ groups: [] })).toThrow(/no door times/)
    expect(() => readAccess([])).toThrow(/no door times/)
    expect(() => readAccess({ version: 2, areas: [] })).toThrow(/another version/)
    const crossed = { ...area, ring: [area.ring[0], area.ring[2], area.ring[1], [0, 1]] }
    expect(() => readAccess({ version: 1, areas: [area, crossed] })).toThrow(
      /Item 2 in "areas" \(hall\): Its sides cross each other\. Nothing was imported\./,
    )
  })
})

describe('door times', () => {
  it('are set for one door, copied to others and taken off again', () => {
    const one = setTimes(base, [door(1)], { hours })
    const many = setTimes(one, [door(2), door(3)], { hours, note: 'Same' })
    expect(many.doors.map((d) => [d.id, d.at])).toEqual([
      ['door-by-1', { door: 1 }],
      ['door-by-2', { door: 2 }],
      ['door-by-3', { door: 3 }],
    ])
    expect(accessProblems(many)).toEqual([])
    const open = setTimes(many, [door(1), door(3)], {})
    expect(open.doors.map((d) => d.id)).toEqual(['door-by-2'])
    // A note alone is not a rule.
    expect(setTimes(open, [door(2)], { note: 'x' }).doors).toEqual([])
    expect(ruleAt(many, { door: 2 })?.note).toBe('Same')
  })
  it('are said in a line', () => {
    const now = at('2027-01-04T10:00')
    expect(doorSummary(undefined, now)).toBe('Open to everyone')
    expect(doorSummary({ hours }, now)).toMatch(/^Open now · locks at .*22:00$/)
    expect(doorSummary({ hours, access: 'fob' }, now)).toMatch(/^Open now · needs a fob from .*22:00$/)
    expect(doorSummary({ hours }, at('2027-01-04T23:00'))).toMatch(/^Locked · opens .*8:00$/)
    expect(doorSummary({ access: 'locked' }, now)).toBe('Always locked')
    expect(doorSummary({ access: 'fob' }, now)).toBe('Fob only')
    expect(doorSummary({ access: 'emergency' }, now)).toBe('Emergency exit only')
    expect(doorSummary({ closed: { to: '2027-01-06' } }, now)).toBe('Closed for now · until the end of 6 January')
    expect(doorSummary({ closed: { from: '2027-01-06' } }, now)).toMatch(/^Open now · closes /)
    expect(doorSummary({ closed: {} }, now)).toBe('Closed for now')
    expect(doorSummary({ hours: { week: { mon: [['08:00', '']] } } as Hours }, now)).toBe('Times not finished')
  })
  it('go with the link they were for, and come back with it', () => {
    const timed = setTimes(base, [{ place: { link: 'way' }, name: link.name }], { access: 'fob' })
    const gone = dropItem(timed, 'links', 'way')
    expect([gone.links, gone.doors]).toEqual([[], []])
    expect(accessStep(timed, gone)).toBe('remove link')
    expect(putBackAccess(timed, gone, 'links', 'way')).toEqual(timed)
  })
})

describe('the changes', () => {
  it('are listed, undone, done again and put back one at a time', () => {
    const shifted = putItem(base, 'areas', { ...area, name: 'Another' })
    const next = putItem(shifted, 'outages', { id: 'lift', name: 'lift 04', at: { lift: 'Lift 04' } })
    expect(accessChanges(base, next).map((c) => [c.list, c.name, c.what])).toEqual([
      ['areas', 'Another', 'Changed'],
      ['outages', 'lift 04', 'Added'],
    ])
    const history = changeAccess(changeAccess(startAccess(base), shifted), next)
    expect(undoAccess(undoAccess(history)).now).toEqual(base)
    expect(redoAccess(undoAccess(history)).now).toEqual(next)
    expect(undoAccess(startAccess(base)).now).toBe(base)
    expect(putBackAccess(base, next, 'areas', 'hall').areas).toEqual(base.areas)
    expect(putBackAccess(base, next, 'outages', 'lift').outages).toEqual([])
    // Fields in another order are the same item.
    const { ring, ...rest } = area
    expect(accessChanges(base, { ...base, areas: [{ ring, ...rest }] })).toEqual([])
  })
  it('make one step of a run of typing', () => {
    const typed = ['A', 'Ab', 'Abc'].reduce(
      (history, name) => changeAccess(history, putItem(history.now, 'areas', { ...area, name }), 'name:hall'),
      startAccess(base) as ReturnType<typeof changeAccess>,
    )
    expect(typed.past).toHaveLength(1)
  })
  it('say what each step did', () => {
    const step = (next: AccessRules) => accessStep(base, next)
    expect(step(setTimes(base, [door(1)], { hours }))).toBe('add times of the door by 1')
    expect(step(setTimes(base, [door(1), door(2)], { hours }))).toBe('add 2 door times')
    expect(step(putItem(base, 'areas', { ...area, id: 'new' }))).toBe('add area')
    expect(step(putItem(base, 'areas', { ...area, ring: [...area.ring, [0, 1]] }))).toBe('move area')
    expect(step(putItem(base, 'areas', { ...area, reason: 'Paint' }))).toBe('change reason')
    expect(step(putItem(base, 'areas', { ...area, from: '2027-01-01' }))).toBe('change dates')
    expect(step(dropItem(base, 'areas', 'hall'))).toBe('remove area')
    expect(step(putItem(base, 'outages', { id: 'l', name: 'lift 04', at: { lift: 'Lift 04' } }))).toBe(
      'out of service: lift 04',
    )
  })
  it('are brought onto a newer file, naming what both changed', () => {
    const mine = putItem(putItem(base, 'areas', { ...area, name: 'Mine' }), 'areas', { ...area, id: 'own' })
    const newer = putItem(putItem(base, 'areas', { ...area, name: 'Theirs' }), 'areas', { ...area, id: 'other' })
    const { rules, both } = ontoAccess(base, mine, newer)
    expect(rules.areas.map((a) => [a.id, a.name])).toEqual([
      ['hall', 'Mine'],
      ['other', 'A hallway'],
      ['own', 'A hallway'],
    ])
    expect(both.map((c) => c.id)).toEqual(['hall'])
  })
  it('leave what is half finished out of the map and of a trial walk', () => {
    const half = putItem(base, 'areas', { ...area, id: 'two', name: '' })
    expect(accessProblems(half).map((p) => [p.list, p.id])).toEqual([['areas', 'two']])
    expect(goodAccess(half).areas.map((a) => a.id)).toEqual(['hall'])
    // A rule for a link that is not there.
    const lost = putItem(base, 'doors', { id: 'd', name: 'd', at: { link: 'gone' }, access: 'fob' })
    expect(goodAccess(lost).doors).toEqual([])
  })
  it('drop what was typed and emptied again, but not what has to be there', () => {
    const dates = [{ from: '', to: '', spans: [] }]
    expect(
      tidy({ id: 'a', name: '', reason: '', from: '', hours: { week: {}, source: '', dates } as Hours, note: 'x' }),
    ).toEqual({ id: 'a', name: '', hours: { week: {}, dates: [{ from: '', spans: [] }] }, note: 'x' })
  })
  it('give every new item an id of its own', () => {
    expect(freshId([], 'the door by 03-3030')).toBe('door-by-03-3030')
    expect(freshId([{ id: 'hallway' }, { id: 'hallway-2' }], 'Hallway')).toBe('hallway-3')
    expect(freshId([], '—')).toBe('item')
  })
  it('say how an area stands', () => {
    expect(areaSummary({ ...area, to: '2027-01-05' }, at('2027-01-04T10:00'))).toBe('Closed · Until 5 January')
    expect(areaSummary({ ...area, mode: 'avoid', hours }, at('2027-01-04T23:00'))).toBe(
      'Best avoided · not at this hour',
    )
  })
})
