import { expect, it } from 'vitest'
import { legendOrder, type LegendKind } from './legendOrder'

const rows: [string, LegendKind | undefined][] = [
  ['Cut', 'area'],
  ['Cut later', 'line'],
  ['Note', undefined],
  ['Past', 'area'],
  ['Crossing', 'point'],
  ['Merge links', 'line'],
]
const names = (order?: 'given' | string[]) =>
  legendOrder(rows, (r) => r[1], order, (r) => r[0]).map((r) => r[0]) // prettier-ignore

it('keeps each kind together, in the order the kinds first appear', () => {
  expect(names()).toEqual(['Cut', 'Past', 'Cut later', 'Merge links', 'Crossing', 'Note'])
})
it('follows an order set by hand, then groups what it leaves out', () => {
  expect(names('given')).toEqual(rows.map((r) => r[0]))
  expect(names(['Merge links', 'Not drawn', 'Past'])).toEqual([
    'Merge links',
    'Past',
    'Cut',
    'Cut later',
    'Crossing',
    'Note',
  ])
})
