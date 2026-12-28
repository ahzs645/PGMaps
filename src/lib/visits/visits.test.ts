import { describe, expect, it } from 'vitest'
import { templates } from '../fieldNotes/forms'
import { serializeNotes, type FieldNote } from '../fieldNotes/notebook'
import { accepted, addVisits, openVisits, readVisits, type Visit } from './visits'

const form = templates.find(({ id }) => id === 'curb_visit')!
const note = (id: string, extra: Partial<FieldNote> = {}): FieldNote =>
  ({
    id,
    at: '2027-05-01T18:00:00.000Z',
    kind: 'point',
    points: [[-122.75, 53.91]],
    title: 'Corner',
    note: '',
    submission: { form, answers: { visit: '2027-05-01', curb: 'raised' } },
    ...extra,
  }) as FieldNote

describe('visits', () => {
  it('reads the visits a Field file holds, and nothing else in it', () => {
    const file = JSON.parse(serializeNotes([note('a'), note('b', { submission: undefined })]))
    expect(readVisits(file, 'curb_visit')).toEqual([
      {
        id: 'a',
        form: 'curb_visit@1',
        at: '2027-05-01T18:00:00.000Z',
        point: [-122.75, 53.91],
        answers: { visit: '2027-05-01', curb: 'raised' },
        decision: 'waiting',
      },
    ])
    expect(readVisits(file, 'tree_visit')).toEqual([])
  })
  it('reads a visit made with the curb form under its first name', () => {
    const [visit] = openVisits(serializeNotes([note('a')]).replaceAll('curb', 'kerb'))
    expect(visit).toMatchObject({ form: 'curb_visit@1', answers: { visit: '2027-05-01', curb: 'raised' } })
    expect(visit.answers).not.toHaveProperty('kerb')
  })
  it('opens a list it saved or a file from Field, and says no to anything else', () => {
    const list = openVisits(serializeNotes([note('a'), note('b', { submission: undefined })]))
    expect(list.map(({ id, form: made }) => [id, made])).toEqual([['a', 'curb_visit@1']])
    expect(openVisits(JSON.stringify(list))).toEqual(list)
    expect(() => openVisits('[{"id":1}]')).toThrow('not a list of visits')
    expect(() => openVisits('{"type":"Feature"}')).toThrow('not a file of notes')
  })
  it('adds a visit once, keeps what a reviewer decided, and uses only what was accepted', () => {
    const [visit] = readVisits(JSON.parse(serializeNotes([note('a')])), 'curb_visit')
    const list: Visit[] = [{ ...visit, decision: 'accepted' }]
    expect(addVisits(list, [visit])).toEqual(list)
    expect(accepted(addVisits(list, [{ ...visit, id: 'b' }])).map(({ id }) => id)).toEqual(['a'])
  })
})
