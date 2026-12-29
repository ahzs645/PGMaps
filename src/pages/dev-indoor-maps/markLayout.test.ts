import { expect, it } from 'vitest'
import type { CampusMark } from './campusMarks'
import { clearMarks, markName, markOrder, numberBox } from './markLayout'

function mark(kind: CampusMark['kind'], x: number, name = 'Marker', y = 0): CampusMark {
  return { id: kind, kind, name, at: [x, y], floor: 'outdoors' }
}
const project = ({ at: [x, y] }: CampusMark) => ({ x, y })

it('keeps a selected place first, then safety and services, without moving a marker', () => {
  const marks = [mark('bike-rack', 4), mark('aed', 0), mark('bike-repair', 65)]
  expect(clearMarks(markOrder(marks), undefined, project)).toBe('aed bike-repair')
  const chosen = 'bike-rack'
  const ranked = markOrder(marks, chosen)
  expect(clearMarks(ranked, chosen, project)).toBe('bike-rack bike-repair')
  expect(clearMarks(ranked, chosen, project, [numberBox({ x: 4, y: 0 }), numberBox({ x: 36, y: 0 })])).toBe('bike-rack')
  expect(clearMarks(markOrder(marks), undefined, (m) => ({ x: project(m).x * 10, y: 0 }))).toBe(
    'aed bike-rack bike-repair',
  )
  expect(marks.map((m) => m.id)).toEqual(['bike-rack', 'aed', 'bike-repair'])
})

it('keeps a landmark caption clear and allows for larger logo icons', () => {
  const lot = mark('parking-lot', 10, 'Parking Lot A')
  expect(markName(lot, false)).toBe(lot.name)
  expect(clearMarks([lot, mark('bike-repair', 40, 'Bike stand', 20), mark('bike-rack', 110)], undefined, project)).toBe(
    'parking-lot bike-rack',
  )
  const pair = [mark('bike-rack', 0), mark('bike-repair', 31)]
  expect(clearMarks(pair, undefined, project)).toBe('bike-rack bike-repair')
  expect(clearMarks(pair, undefined, project, [], () => 36)).toBe('bike-rack')
  expect(clearMarks([], undefined, project)).toBe('')
})
