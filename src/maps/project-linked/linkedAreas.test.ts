import { describe, expect, it } from 'vitest'
import { areaPoint, createAreaCursor } from './linkedAreas'

it('refreshes readouts only when the cursor crosses a boundary and releases subscriptions', () => {
  const area = { id: '1', name: 'One', county: '', values: [], rings: [], path: '', l: 0, t: 0, r: 1, b: 1 }
  const cursor = createAreaCursor(area)
  const seen: Array<string | undefined> = []
  const unsubscribe = cursor.subscribe(() => seen.push(cursor.read()?.id))
  cursor.move(area)
  cursor.move(undefined)
  cursor.move(undefined)
  cursor.move(area)
  unsubscribe()
  cursor.move(undefined)
  expect(seen).toEqual([undefined, '1'])
})

describe('area selection from a linked map table', () => {
  it('places the marker on land even when the centre is inside a hole', () => {
    const outer = [0, 0, 10, 0, 10, 10, 0, 10]
    const hole = [1, 1, 9, 1, 9, 9, 1, 9]
    expect(areaPoint({ rings: [outer, hole] })).toEqual({ x: 5, y: 0.5 })
  })

  it('can pick a separate polygon without falling in the space between parts', () => {
    const small = [0, 0, 1, 0, 1, 2, 0, 2]
    const large = [8, 0, 10, 0, 10, 2, 8, 2]
    expect(areaPoint({ rings: [small, large] })).toEqual({ x: 9, y: 1 })
  })

  it('leaves the previous selection alone when the geometry has no interior', () => {
    expect(areaPoint({ rings: [[0, 1, 1, 1, 2, 1]] })).toBeUndefined()
  })
})
