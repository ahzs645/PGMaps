import { expect, it } from 'vitest'

import { lineList } from '@/lib/photoMatching/surfaceLines'
import { pastRooms } from './pastRooms'

it('ends the lines of the ground where the rooms of a floor begin', () => {
  const rooms = { corner: [2, 0], cell: 1, across: 3, down: 1, cells: new Uint8Array(3).fill(255) } as const
  const row = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5].map((x) => [x, 0, 0.5])
  const { paths, buildings } = pastRooms({ paths: lineList([row]), buildings: lineList([row]) }, rooms)
  expect([...paths!.ends]).toEqual([3, 6])
  expect([...paths!.points].filter((_, i) => i % 3 === 0)).toEqual([0.5, 1.5, 2.5, 4.5, 5.5, 6.5])
  expect(buildings!.ends).toHaveLength(1)
})
