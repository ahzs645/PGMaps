import { expect, it } from 'vitest'
import { exportGroups, matchingRecords, missingPhotos } from '../src/field/exportReview'
import type { FieldNote } from '@/lib/fieldNotes/notebook'
it('uses current matching records without taking unrelated work or replacing edits with the old file', () => {
  const p: FieldNote = { kind: 'point', id: '1', at: new Date(0).toISOString(), note: 'old', points: [[1, 2]] }
  const current = new Map([
    ['1', { note: { ...p, note: 'new' } }],
    ['2', { note: { ...p, id: '2' } }],
  ])
  const selection = matchingRecords([p, { ...p, id: '3', title: 'Creek' }], current)
  expect([...selection.ids]).toEqual(['1'])
  expect(selection.missing).toEqual(['Creek'])
  expect(current.get('1')?.note.note).toBe('new')
})
import { makeObservation } from '../src/observations/model'
import { observationsKml } from '../src/observations/exportKml'
it('keeps unassigned points and other packs out of the selected field return', async () => {
  const observations = ['one', 'two', null].map((issueId, i) =>
    makeObservation(
      { issueId, checkId: null, coordinate: [1, 2], source: 'map', note: 'Point ' + i, photo: i + '.jpg' },
      String(i),
      new Date(0),
    ),
  )
  const groups = exportGroups(observations, [])
  const selected = groups.find((g) => g.value === 'pack-two')!.points
  expect(selected).toEqual([observations[1]])
  expect(groups.find((g) => g.value === 'none')?.points).toEqual([observations[2]])
  expect(groups.find((g) => g.value === 'all')?.points).toEqual(observations)
  const xml = observationsKml({ observations: selected, issues: [], exportedAt: new Date(0).toISOString() })
  expect(xml).toContain('1.jpg')
  expect(xml).not.toContain('0.jpg')
  expect(xml).not.toContain('2.jpg')
  const problems = await missingPhotos(
    [
      { label: 'First', files: ['a', 'b'] },
      { label: 'Second', files: ['b'] },
    ],
    async (file) => {
      if (file === 'b') throw Error()
    },
  )
  expect(problems).toEqual(['First · photo 2 is missing or unreadable.', 'Second · photo 1 is missing or unreadable.'])
})
