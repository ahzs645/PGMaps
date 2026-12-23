import { describe, expect, it } from 'vitest'
import { insideMetres, isInside } from './areaShape'
import { areaLines, areaMiddle, hatchLines } from './closedAreaView'
import { areaAt, type Hits } from './floorOverlay'

type Ring = [number, number][]
const box: Ring = [
  [0, 0],
  [10, 0],
  [10, 6],
  [0, 6],
]
// Its middle by its corners is outside it.
const bent: Ring = [
  [0, 0],
  [12, 0],
  [12, 2],
  [2, 2],
  [2, 12],
  [0, 12],
]

describe('the lines across a blocked area', () => {
  it.each([
    ['a box', box],
    ['a bent area', bent],
  ])('stay inside %s, whichever way round it was drawn', (_, ring) => {
    for (const drawn of [ring, ring.slice().reverse()]) {
      const lines = hatchLines(drawn, 0.5)
      expect(lines.length).toBeGreaterThan(10)
      for (const [a, b] of lines) {
        const long = Math.hypot(b[0] - a[0], b[1] - a[1])
        expect(insideMetres([[...a], [...b]], drawn)).toBeCloseTo(long, 3)
      }
    }
  })
  it('get no more numerous than asked for in a very large one', () => {
    expect(
      hatchLines(
        box.map(([x, z]) => [x * 500, z * 500]),
        0.5,
      ).length,
    ).toBeLessThanOrEqual(121)
  })
  it('leave the name somewhere inside', () => {
    expect(areaMiddle(box)).toEqual([5, 3])
    expect(isInside([...areaMiddle(bent)], bent)).toBe(true)
  })
})

describe('tapping a blocked area', () => {
  const box = { x0: 0, x1: 100, y0: 0, y1: 100 }
  const ring: Ring = [
    [0, 0],
    [100, 0],
    [0, 100],
  ]
  const area: Hits[number] = { box, hit: undefined, drawn: false, area: { id: 'works', ring } }
  it('goes by its own shape', () => {
    expect(areaAt([area], { x: 20, y: 20 })).toBe('works')
    expect(areaAt([area], { x: 90, y: 90 })).toBeUndefined()
  })
  it('leaves the names over it to be tapped themselves', () => {
    const name: Hits[number] = {
      box: { x0: 10, x1: 30, y0: 10, y1: 30 },
      hit: { room: '03-3030', storey: '4' },
      drawn: true,
    }
    expect(areaAt([name, area], { x: 20, y: 20 })).toBeUndefined()
    expect(areaAt([name, area], { x: 50, y: 20 })).toBe('works')
  })
  it('says why and until when', () => {
    const works = { id: 'a', name: 'Works', floor: '4' as const, ring, mode: 'closed' as const }
    expect(areaLines(works)).toEqual([])
    const dated = areaLines({ ...works, reason: 'New carpet', from: '2026-07-01', to: '2026-07-14', note: 'Ask at 07' })
    expect(dated).toHaveLength(3)
    expect([dated[0], dated[2]]).toEqual(['New carpet', 'Ask at 07'])
  })
})
