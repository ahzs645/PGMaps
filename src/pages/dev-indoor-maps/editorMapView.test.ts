import { describe, expect, it } from 'vitest'
import type { CampusMark } from './campusMarks'
import { tapsAt } from './editorMapView'
import type { Hits, OverlayState } from './floorOverlay'

const mark: CampusMark = {
  id: 'lockers-a',
  kind: 'lockers',
  name: 'Made-up lockers',
  floor: '1',
  building: '07',
  at: [0, 0],
}
const box = (r: number) => ({ x0: 50 - r, x1: 50 + r, y0: 50 - r, y1: 50 + r })
const ring: [number, number][] = [
  [0, 0],
  [100, 0],
  [100, 100],
  [0, 100],
]
const lockers: Hits[number] = { box: box(8), hit: { mark, storey: '1' }, drawn: true }
const name: Hits[number] = { box: box(12), hit: { room: '07-2', storey: '1' }, drawn: true }
const area: Hits[number] = { box: box(50), hit: undefined, drawn: false, area: { id: 'works', ring } }
/** A floor with one room everywhere on it. */
const floor = (room: string | null, unlisted = false) =>
  [
    { layer: { room: () => room }, scene: { storey: '1', rooms: new Map([['07-1', { unlisted }]]) } },
  ] as unknown as Pick<OverlayState, 'layer' | 'scene'>[]
const at = { x: 50, y: 50 }

describe('what is under a tap on a floor', () => {
  it('is the mark, the room and the blocked area together', () => {
    expect(tapsAt([lockers, area], floor('07-1'), at)).toEqual([
      { mark, storey: '1' },
      { room: '07-1', storey: '1', unlisted: false },
      { area: 'works' },
    ])
    expect(tapsAt([lockers, area], floor('07-1'), { x: 90, y: 90 })).toEqual([
      { room: '07-1', storey: '1', unlisted: false },
      { area: 'works' },
    ])
  })
  it('takes a name for its own room, not the one under it', () => {
    expect(tapsAt([name], floor('07-1'), at)).toEqual([{ room: '07-2', storey: '1' }])
  })
  it('says which rooms are not in the directory', () => {
    expect(tapsAt([], floor('07-1', true), at)).toEqual([{ room: '07-1', storey: '1', unlisted: true }])
  })
  it('lists every room in reach where the drawing has no rooms of its own', () => {
    const near = (room: string): Hits[number] => ({ box: box(20), hit: { room, storey: '1' }, drawn: false })
    expect(tapsAt([near('a'), near('b')], floor(null), at)).toHaveLength(2)
  })
  it('leaves a route’s button alone', () => {
    expect(tapsAt([{ box: box(9), hit: { go: '2' }, drawn: true }, lockers], floor('07-1'), at)).toEqual([])
  })
})
