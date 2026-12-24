import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { visitorDirectory } from '../../../scripts/indoor-maps/directory/rooms.mjs'
import {
  formatReviewed,
  problems,
  rebuildDirectory,
  type Reviewed,
} from '../../../scripts/indoor-maps/directory/build.mjs'
import { modelRooms } from './modelNumbers'
import { officeDirectory, placeNumber, type OfficePacket } from './offices'
import {
  addGroup,
  addRoom,
  change,
  changeCount,
  changeGroup,
  changeRoom,
  changedParts,
  emptyDraft,
  groupNow,
  importReviewed,
  moveInOrder,
  moveRoom,
  newId,
  onto,
  possibleParents,
  readDraft,
  readReviewed,
  redo,
  removeGroup,
  removeRoom,
  revertGroup,
  reviewedWith,
  startHistory,
  stepName,
  undo,
  type Desk,
  type Draft,
} from './organizationDraft'
import visitor from './visitor.json'
import { createWalking } from './walking'

const source = 'https://www.unbc.ca/people/contact'
const file: Reviewed = {
  groups: [
    {
      id: 'paper',
      name: 'Over the Edge',
      kind: 'student',
      url: 'https://overtheedge.unbc.ca/',
      rooms: [{ room: '06-350', what: 'Newspaper office', source, says: '6-350' }],
      note: 'Weekly',
    },
    { id: 'union', name: 'Union', kind: 'student', url: 'https://u.ca/', rooms: [{ room: '06-370', source }] },
    {
      id: 'food-bank',
      name: 'Food Bank',
      kind: 'student',
      url: 'https://u.ca/food',
      parent: 'union',
      rooms: [{ room: '06-370', source }],
    },
  ],
  sections: { housing: 'service' },
  names: { housing: 'Housing' },
}
const packet: OfficePacket = {
  format: 'campus-directory',
  version: 1,
  retrieved: '2026-12-01',
  groups: [
    ...file.groups.map((group) => ({ ...group, rooms: group.rooms?.map(({ says: _, ...room }) => room) })),
    {
      id: 'housing',
      name: 'Housing',
      kind: 'service',
      url: 'https://www.unbc.ca/housing',
      rooms: [{ room: '09-100', source: 'https://www.unbc.ca/housing/contact' }],
    },
  ],
  people: [],
}
const start: Desk = { file, packet, draft: emptyDraft('one') }
/** Each edit made to what the last one left. */
const after = (...edits: ((desk: Desk) => Draft)[]): Desk =>
  edits.reduce((desk, edit) => ({ ...desk, draft: edit(desk) }), start)
const result = (desk: Desk) => reviewedWith(desk.file, desk.draft)
const built = (desk: Desk) => rebuildDirectory({ packet, base: file, reviewed: result(desk) })
const group = (desk: Desk, id: string) => result(desk).groups.find((g) => g.id === id)

describe('the rooms of an organization', () => {
  it('combines two rooms, each with its own number and label', () => {
    const desk = after(
      (d) => addRoom(d, 'paper', '06-352'),
      (d) => changeRoom(d, 'paper', '06-352', { what: 'Layout', enter: '06-350' }),
      (d) => changeGroup(d, 'paper', { together: true }),
    )
    expect(built(desk).groups.find((g) => g.id === 'paper')).toMatchObject({
      together: true,
      rooms: [
        { room: '06-350', what: 'Newspaper office' },
        { room: '06-352', what: 'Layout', source: 'reported', enter: '06-350' },
      ],
    })
    expect(problems(result(desk), { packet: built(desk) })).toEqual([])
    // The room that was there keeps its words, and the file its order of keys.
    expect(group(desk, 'paper')?.rooms?.[0].says).toBe('6-350')
    expect(Object.keys(group(desk, 'paper')!)).toEqual(['id', 'name', 'kind', 'url', 'rooms', 'note', 'together'])
    expect(result(desk).groups[1]).toBe(file.groups[1])
  })

  it('makes the first room the main one', () => {
    const desk = after(
      (d) => addRoom(d, 'paper', '06-352'),
      (d) => moveRoom(d, 'paper', '06-352', -1),
    )
    expect(group(desk, 'paper')?.rooms?.map((r) => r.room)).toEqual(['06-352', '06-350'])
    // The end of the list stays the end.
    expect(moveRoom(desk, 'paper', '06-350', 1)).toEqual(desk.draft)
  })

  it('drops what a removed room leaves behind', () => {
    const desk = after(
      (d) => addRoom(d, 'paper', '06-352'),
      (d) => changeRoom(d, 'paper', '06-350', { enter: '06-352' }),
      (d) => changeGroup(d, 'paper', { together: true, front: '06-352' }),
      (d) => removeRoom(d, 'paper', '06-352'),
    )
    expect(desk.draft).toEqual(emptyDraft('one'))
  })

  it('drops the words on a page when the page changes, and only then', () => {
    const says = (patch: object) =>
      group(
        after((d) => changeRoom(d, 'paper', '06-350', patch)),
        'paper',
      )?.rooms?.[0]
    expect(says({ what: 'Office' })).toHaveProperty('says', '6-350')
    expect(says({ source: 'reported' })).not.toHaveProperty('says')
  })
})

describe('the order at a shared room', () => {
  const shown = ['union', 'food-bank']
  it('is written by room, and left out when it is the usual one', () => {
    const desk = after((d) => moveInOrder(d, '06-370', shown, 'food-bank', -1))
    expect(result(desk).order).toEqual({ '06-370': ['food-bank', 'union'] })
    expect(built(desk).order).toEqual({ '06-370': ['food-bank', 'union'] })
    expect(moveInOrder(desk, '06-370', ['food-bank', 'union'], 'food-bank', 1)).toEqual(emptyDraft('one'))
  })
  it('goes when a group leaves the room', () => {
    const desk = after(
      (d) => moveInOrder(d, '06-370', shown, 'food-bank', -1),
      (d) => removeRoom(d, 'food-bank', '06-370'),
    )
    expect(result(desk)).not.toHaveProperty('order')
    expect(problems(result(desk), { packet: built(desk) })).toEqual([])
  })
})

describe('a group that only UNBC’s pages give', () => {
  it('becomes a reviewed one with the edit alone, and keeps its published room', () => {
    const desk = after((d) => changeGroup(d, 'housing', { short: 'Residence' }))
    expect(group(desk, 'housing')).toEqual({
      id: 'housing',
      name: 'Housing',
      kind: 'service',
      url: 'https://www.unbc.ca/housing',
      short: 'Residence',
    })
    expect(built(desk).groups.find((g) => g.id === 'housing')?.rooms).toEqual(packet.groups[3].rooms)
    expect(changeGroup(desk, 'housing', { short: '' })).toEqual(emptyDraft('one'))
  })
  it('takes its rooms into the file once they are edited, and gives them back when they are not', () => {
    const desk = after((d) => addRoom(d, 'housing', '09-101'))
    expect(group(desk, 'housing')?.rooms?.map((r) => r.room)).toEqual(['09-100', '09-101'])
    expect(removeRoom(desk, 'housing', '09-101')).toEqual(emptyDraft('one'))
    const none = after((d) => removeRoom(d, 'housing', '09-100'))
    expect(group(none, 'housing')?.rooms).toEqual([])
    expect(groupNow(none, 'housing')?.rooms).toEqual([])
  })
})

describe('adding and removing', () => {
  it('names a new group after itself', () => {
    expect(newId(start, 'Café & Crêpes')).toBe('cafe-crepes')
    expect(newId(start, 'Housing')).toBe('housing-2')
    const desk = after((d) => addGroup(d, { id: 'chess', name: 'Chess ', kind: 'student', room: '06-352' }))
    expect(result(desk).groups.at(-1)).toMatchObject({ name: 'Chess', url: '', rooms: [{ room: '06-352' }] })
    expect(problems(result(desk)).map((p) => [p.id, p.field])).toEqual([['chess', 'url']])
  })
  it('leaves the parts of a removed group standing, and puts them back with it', () => {
    const desk = after(
      (d) => moveInOrder(d, '06-370', ['union', 'food-bank'], 'food-bank', -1),
      (d) => removeGroup(d, 'union'),
    )
    expect(result(desk).groups.map((g) => g.id)).toEqual(['paper', 'food-bank'])
    expect(problems(result(desk), { packet: built(desk) })).toEqual([])
    expect(revertGroup(desk, 'union')).toEqual(emptyDraft('one'))
  })
  it('offers no parent that is already a part', () => {
    expect(possibleParents(packet.groups, 'union').map((g) => g.id)).toEqual(['paper', 'housing'])
  })
})

describe('undo and redo', () => {
  it('goes back a step at a time, with a run of typing as one', () => {
    const name = (text: string) => changeGroup(start, 'paper', { name: text })
    let history = startHistory(start.draft)
    for (const text of ['O', 'OT', 'OTE']) history = change(history, name(text), 'paper/name')
    history = change(history, changeGroup({ ...start, draft: history.now }, 'paper', { kind: 'service' }))
    expect(history.past).toHaveLength(2)
    history = undo(history)
    expect(history.now).toEqual(name('OTE'))
    expect(undo(undo(history)).now).toBe(start.draft)
    expect(redo(redo(undo(history))).now.groups.paper.now?.kind).toBe('service')
  })
})

describe('a draft kept in the browser', () => {
  const desk = after(
    (d) => addRoom(d, 'paper', '06-352'),
    (d) => changeGroup(d, 'paper', { note: undefined }),
    (d) => removeGroup(d, 'food-bank'),
  )
  it('reads back as it was', () => {
    const back = readDraft(JSON.stringify(desk.draft))!
    expect(formatReviewed(reviewedWith(file, back))).toBe(formatReviewed(result(desk)))
    expect(readDraft(null)).toBeUndefined()
    expect(() => readDraft('{"base":"one","groups":{"a":{"now":3}},"order":{}}')).toThrow()
  })
  it('stays as it is on the same file', () => {
    expect(onto(desk.draft, 'one', file)).toBe(desk.draft)
  })
  it('goes on top of a newer file, and says what changed in both', () => {
    const [paper, ...rest] = file.groups
    const newer: Reviewed = {
      ...file,
      groups: [{ ...paper, name: 'OTE', note: 'Monthly' }, ...rest, { ...paper, id: 'new' }],
    }
    const draft = onto(desk.draft, 'two', newer)
    expect(draft).toMatchObject({ base: 'two', moved: ['paper'] })
    const next = reviewedWith(newer, draft)
    expect(next.groups.map((g) => g.id)).toEqual(['paper', 'union', 'new'])
    expect(next.groups[0]).toMatchObject({ name: 'OTE', rooms: [{ room: '06-350' }, { room: '06-352' }] })
    expect(next.groups[0]).not.toHaveProperty('note')
  })
  it('is empty once the file has the changes', () => {
    expect(changeCount(onto(desk.draft, 'two', result(desk)))).toBe(0)
  })
})

describe('importing a copy of the file', () => {
  const desk: Desk = { file, packet, draft: emptyDraft('one') }
  it('takes what the copy has different, and gives the same file back', () => {
    const [first, ...rest] = desk.file.groups
    const other: Reviewed = {
      ...desk.file,
      groups: [{ ...first, name: 'Renamed' }, ...rest.slice(1), { ...first, id: 'another' }],
      order: { '06-350': ['another', first.id] },
    }
    const draft = importReviewed(desk, readReviewed(JSON.stringify(other)))
    expect(Object.keys(draft.groups).sort()).toEqual([first.id, rest[0].id, 'another'].sort())
    expect(draft.groups[rest[0].id]).not.toHaveProperty('now')
    expect(reviewedWith(desk.file, draft)).toEqual(other)
    expect(changeCount(importReviewed(desk, desk.file))).toBe(0)
  })
  it('says what is wrong with another file', () => {
    expect(() => readReviewed('{')).toThrow(/JSON/)
    expect(() => readReviewed('{"type":"FeatureCollection"}')).toThrow(/organizations.json/)
    expect(() => readReviewed('{"version":1,"trails":"a","points":{},"paths":{}}')).toThrow(/Edit paths/)
    expect(() => importReviewed(desk, { ...desk.file, names: { a: 'b' } })).toThrow(/sections/)
  })
})

describe('the project’s own file', () => {
  it('has nothing to fix, and stays so when any shared room is put in another order', async () => {
    const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
    const file: Reviewed = read('../../../scripts/indoor-maps/directory/organizations.json')
    const packet: OfficePacket = read('./campus-directory.json')
    const campus = await visitorDirectory()
    const offices = officeDirectory(packet, {
      ...campus,
      network: createWalking(read('./trails.json'), read('./campus-paths.json'), read('./approaches.json')),
      modelRooms: modelRooms(read('./model-numbers.json'), visitor.sha256, campus.directory),
    })
    const known = { packet, rooms: (room: string) => !!offices.placeOf(room) }
    expect(problems(file, known)).toEqual([])
    const places = new Set(
      packet.groups.flatMap((g) => g.rooms?.flatMap(({ room }) => offices.placeOf(room) ?? []) ?? []),
    )
    for (const place of places) {
      const ids = offices.at(place).flatMap(({ group }) => group?.id ?? [])
      if (ids.length < 2) continue
      const draft = moveInOrder({ file, packet, draft: emptyDraft('one') }, placeNumber(place), ids, ids[0], 1)
      expect(problems(reviewedWith(file, draft), known)).toEqual([])
    }
  })
})

describe('what a step is called', () => {
  const step = (edit: (desk: Desk) => Draft, from = start) => stepName(from, from.draft, edit(from))
  const hours = {
    week: { mon: [['08:30', '16:30'] as [string, string]] },
    source: 'On the door',
    checked: '2026-12-01',
  }

  it('names the field, the room or the organization', () => {
    expect(step((d) => changeGroup(d, 'paper', { hours }))).toBe('change hours')
    expect(step((d) => changeGroup(d, 'paper', { url: 'https://o.ca/' }))).toBe('change website')
    expect(step((d) => changeGroup(d, 'paper', { icon: 'news' }))).toBe('change map icon')
    expect(step((d) => addRoom(d, 'paper', '06-352'))).toBe('add room')
    expect(step((d) => removeRoom(d, 'paper', '06-350'))).toBe('remove room')
    expect(step((d) => addGroup(d, { id: 'new', name: 'New', kind: 'service' }))).toBe('add organization')
    expect(step((d) => removeGroup(d, 'paper'))).toBe('remove organization')
    // Its part leaves it in the same step.
    expect(step((d) => removeGroup(d, 'union'))).toBe('remove organization')
    expect(step((d) => moveInOrder(d, '06-370', ['union', 'food-bank'], 'food-bank', -1))).toBe('change order')
  })

  it('has the same name undone', () => {
    const desk = after((d) => changeGroup(d, 'paper', { hours }))
    expect(stepName(desk, desk.draft, start.draft)).toBe('change hours')
  })

  it('counts an import that changes several', () => {
    const desk = after((d) => changeGroup(d, 'paper', { note: 'One' }))
    expect(stepName(desk, start.draft, changeGroup(desk, 'union', { note: 'Two' }))).toBe('change 2 organizations')
  })

  it('lists what changed in one', () => {
    const [was] = file.groups
    expect(changedParts(was, { ...was, hours, url: 'https://o.ca/' })).toBe('website, hours')
    expect(changedParts(was, was)).toBe('')
  })

  it('keeps the new fields in a saved draft, and drops them when they are emptied', () => {
    const extra = { hours, icon: 'news', show: 'icon', links: [{ title: 'Shop', url: 'https://o.ca/shop' }] } as const
    const desk = after((d) => changeGroup(d, 'paper', { ...extra, links: [...extra.links] }))
    expect(readDraft(JSON.stringify(desk.draft))).toEqual(desk.draft)
    expect(readReviewed(formatReviewed(result(desk)))).toEqual(result(desk))
    expect(importReviewed(start, readReviewed(formatReviewed(result(desk))))).toEqual(desk.draft)
    const back = changeGroup(desk, 'paper', { hours: undefined, icon: undefined, show: undefined, links: [] })
    expect(back).toEqual(start.draft)
  })
})
