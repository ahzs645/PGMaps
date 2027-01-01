import { expect, it, vi } from 'vitest'
import type { CampusMark } from './campusMarks'
import { numberBoxes, placeNumbers } from './campusLabels'
import { clearMarks, labelRoom, layMarks, markName, markOrder, numberBox, type PlacedMark } from './markLayout'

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

const size = () => ({ width: 24, height: 24 })
/** A building's number and its name to the right. */
const hall = [
  { x: 0, y: 0, width: 29, height: 26 },
  { x: 65, y: 0, width: 110, height: 26 },
]

it('stands a pin aside for a building name, or leaves it out where that is too far', () => {
  const edge = mark('bike-repair', 60, 'Charger', 12)
  const under = mark('bike-rack', 60, 'Bike rack', 2)
  const [at] = layMarks([edge], undefined, { project, size, labels: hall }).marks
  expect(at).toMatchObject({ id: 'bike-repair', x: 0, side: 'down' })
  // Clear of the name, whose lower edge is at 13.
  expect(12 + at.y - 12).toBeGreaterThan(13)
  expect(layMarks([under], undefined, { project, size, labels: hall }).marks).toEqual([])
  // Only a building's label moves a pin.
  expect(layMarks([edge], undefined, { project, size, reserved: hall }).marks).toEqual([])
  // The chosen one always shows, clear of the name, and so does its own name.
  const [own] = layMarks([under], under.id, { project, size, labels: hall }).marks
  expect(Math.abs(2 + own.y)).toBeGreaterThan(25)
  expect(own.name).toBeDefined()
})

it('puts a name on the other side of its pin or leaves it out, and keeps the pin', () => {
  const lot = mark('parking-lot', 0, 'Parking Lot A')
  const below = { x: 0, y: 30, width: 60, height: 20 }
  const above = { ...below, y: -30 }
  const name = (labels: (typeof below)[]) =>
    layMarks([lot], undefined, { project, size, labels }).marks.map((at) => at.name)
  expect(name([])).toEqual(['under'])
  expect(name([below])).toEqual(['above'])
  expect(name([below, above])).toEqual([undefined])
  // Another pin comes before a name.
  const rack = mark('bike-rack', 20, 'Bike rack', 28)
  expect(layMarks([lot, rack], undefined, { project, size }).marks.map(({ id, name }) => [id, name])).toEqual([
    ['parking-lot', 'above'],
    ['bike-rack', undefined],
  ])
})

it('says what marks and names cover, and tells the marks of the chosen room only when it has moved', () => {
  const lot = mark('parking-lot', 0, 'Parking Lot A')
  const other = { x: 900, y: 900, width: 9, height: 9 }
  const { boxes } = layMarks([lot], undefined, { project, size, labels: [other], reserved: [other] })
  expect(boxes).toHaveLength(2)
  expect(boxes[0]).toEqual({ ...project(lot), ...size() })
  const room = labelRoom()
  const told = vi.fn()
  const leave = room.follow(told)
  room.choose({ ...other })
  room.choose({ ...other })
  expect(told).toHaveBeenCalledTimes(1)
  room.choose(undefined)
  expect(told).toHaveBeenCalledTimes(2)
  leave()
  room.choose(other)
  expect(told).toHaveBeenCalledTimes(2)
})

it('does not blink where a label just touches a mark', () => {
  const lot = mark('parking-lot', 0, 'Parking Lot A')
  let shown: PlacedMark[] = []
  const seen = new Set<string>()
  // Two labels that tremble by a pixel, as rounding makes them while the map moves.
  for (let i = 0; i < 40; i++) {
    const labels = [
      { x: 26 + (i % 2), y: 0, width: 29, height: 26 },
      { x: 0, y: 34 + (i % 2), width: 29, height: 26 },
    ]
    shown = layMarks([lot], undefined, { project, size, labels, shown }).marks
    if (i > 1) seen.add(JSON.stringify(shown.map(({ side, name }) => [side, name])))
  }
  expect(seen.size).toBe(1)
})

it('knows what a building’s number and name cover', () => {
  const homes = [{ id: '03', at: { x: 200, y: 100 } }]
  const [number, name] = numberBoxes(homes, placeNumbers(homes, { width: 800 }))
  expect(number).toMatchObject({ x: 200, y: 100 })
  expect(name.x - name.width / 2).toBeCloseTo(number.x + number.width / 2)
  expect(name.width).toBeGreaterThan(90)
  expect(numberBoxes(homes, placeNumbers(homes, { width: 60 }))).toHaveLength(1)
  expect(numberBoxes(homes, [null])).toEqual([])

  const room = labelRoom()
  let calls = 0
  const leave = room.follow(() => calls++)
  room.set([number])
  leave()
  room.set(undefined)
  expect([calls, room.boxes]).toEqual([1, undefined])
})
