import { expect, it } from 'vitest'
import type { Lies } from '@/lib/photoMatching/lineFit'
import { linePlaces, viewFit, type SeenLine } from './lineCheck'

/** Points every 10 cm along a line of so many metres to the east. */
const line = (x: number, long: number, lies: Lies, layer = 'walls'): SeenLine[] =>
  Array.from({ length: Math.round(long * 10) }, (_, i) => ({ at: [x + i / 10 + 0.05, 1, 2], layer, lies }))

it('tells how much of what is seen lies on the photo, by layer too', () => {
  const { share, points, layers } = viewFit([...line(0, 3, 'on'), ...line(0, 1, 'off', 'stairs')])
  expect([share, points]).toEqual([0.75, 40])
  expect(layers).toEqual({ walls: { share: 1, points: 30 }, stairs: { share: 0, points: 10 } })
  expect(viewFit([]).share).toBe(0)
})

it('finds the one stretch that most photos have nothing at', () => {
  const places = linePlaces()
  for (const [i, id] of ['a', 'b', 'c', 'd', 'e'].entries())
    places.add(id, i / 10, [...line(0, 6, 'on'), ...line(6, 3, i ? 'off' : 'on'), ...line(20, 3, 'on')])
  const [found, ...more] = places.off()
  expect(more).toEqual([])
  expect(found.layer).toBe('walls')
  expect(found.at[0]).toBeCloseTo(7.5, 1)
  // The best fitting photo first.
  expect(found.off).toEqual(['e', 'd', 'c', 'b'])
  expect(found.seen).toHaveLength(5)
})

it('says nothing of what few photos see, or what only some of them lack', () => {
  const few = linePlaces()
  for (const id of ['a', 'b', 'c']) few.add(id, 0.5, line(0, 3, 'off'))
  expect(few.off()).toEqual([])
  expect(few.off({ photos: 3 })).toHaveLength(1)
  const some = linePlaces()
  for (const [i, id] of ['a', 'b', 'c', 'd'].entries()) some.add(id, 0.5, line(0, 3, i < 2 ? 'off' : 'on'))
  expect(some.off()).toEqual([])
})

it('says the same of photos that were looked at in two parts', () => {
  const [whole, first, second] = [linePlaces(), linePlaces(), linePlaces()]
  for (const [i, id] of ['a', 'b', 'c', 'd', 'e'].entries())
    for (const places of [whole, i < 2 ? first : second]) places.add(id, i / 10, line(i / 2, 4, 'off'))
  first.join(JSON.parse(JSON.stringify(second.votes())))
  expect(first.off()).toEqual(whole.off())
  expect(whole.off()).toHaveLength(1)
})
