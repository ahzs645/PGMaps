import { expect, it } from 'vitest'
import type { OfficeRead } from '@/lib/forestry/officeLayers/web'
import { officeOverlap } from './officeOverlap'

const box = (w: number, s: number, e: number, n: number) => ({
  type: 'Polygon' as const,
  coordinates: [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ],
})
const block = box(-122.5, 54, -122.49, 54.01)
const read = (status: OfficeRead['status'], ...shapes: object[]): OfficeRead => ({
  status,
  features: shapes.map((geometry) => ({ geometry, properties: {} })) as OfficeRead['features'],
})
const say = (r?: OfficeRead) => officeOverlap({ use: 'out' }, r, block)

it('measures the part of the block inside the layer, counting shared ground once', () => {
  const half = box(-122.5, 54, -122.495, 54.01)
  const { state, words } = say(read('read', half, half))
  expect(state).toBe('on')
  expect(words).toMatch(/\(50%\) of the block is in it\. You keep blocks out of it\./)
})

it('says clear only when the whole layer was read', () => {
  const away = box(-122.4, 54, -122.39, 54.01)
  expect(say(read('read', away)).state).toBe('clear')
  expect(say(read('part', away)).state).toBe('unknown')
  expect(say(read('failed')).state).toBe('unknown')
  expect(say(undefined).state).toBe('reading')
  expect(say(read('read', { type: 'Point', coordinates: [-122.495, 54.005] })).words).toMatch(/1 line or point is/)
})
