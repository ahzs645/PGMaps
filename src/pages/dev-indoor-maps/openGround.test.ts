import { expect, it, vi } from 'vitest'
import { openGround } from './groundGrade'

vi.mock('maplibre-gl', () => ({ addProtocol: () => {} }))

const CLOSED = 'unbc-ground://closed/{z}/{x}/{y}'
const OPEN = 'unbc-ground://open/{z}/{x}/{y}'

function fakeMap(moving: boolean, { height = 765, listed = true } = {}) {
  const heard = new Map<string, Set<() => void>>()
  const options = { tiles: [CLOSED] }
  const source = {
    // MapLibre has these only once the source has loaded.
    tiles: listed ? [CLOSED] : undefined,
    serialize: () => options,
    setTiles: (tiles: string[]) => void (source.tiles = options.tiles = tiles),
  }
  let clamped = true
  return {
    source,
    moving,
    clamped: () => clamped,
    isMoving() {
      return this.moving
    },
    getTerrain: () => ({ source: 'ground' }),
    getSource: () => source,
    getCenterClampedToGround: () => clamped,
    getCenterElevation: () => height,
    setCenterClampedToGround: (next: boolean) => void (clamped = next),
    once: (name: string, listener: () => void) => heard.set(name, (heard.get(name) ?? new Set()).add(listener)),
    off: (name: string, listener: () => void) => heard.get(name)?.delete(listener),
    fire(name: string) {
      const listeners = [...(heard.get(name) ?? [])]
      heard.delete(name)
      for (const listener of listeners) listener()
    },
  }
}
const swap = (map: ReturnType<typeof fakeMap>, open: boolean) =>
  openGround(map as unknown as Parameters<typeof openGround>[0], open)

it('takes the ground away at once on a map that stands still, and the camera keeps its height', () => {
  const map = fakeMap(false)
  swap(map, true)
  expect([map.source.serialize().tiles[0], map.clamped()]).toEqual([OPEN, false])
  map.fire('movestart')
  expect(map.clamped()).toBe(true)
})

it('waits for the end of a move', () => {
  const map = fakeMap(true)
  swap(map, true)
  expect([map.source.serialize().tiles[0], map.clamped()]).toEqual([CLOSED, true])
  map.moving = false
  map.fire('moveend')
  expect([map.source.serialize().tiles[0], map.clamped()]).toEqual([OPEN, false])
})

it('changes nothing where the floor opens and closes within one move', () => {
  const map = fakeMap(true)
  const forget = swap(map, true)
  forget?.()
  swap(map, false)
  map.fire('moveend')
  expect([map.source.serialize().tiles[0], map.clamped()]).toEqual([CLOSED, true])
})

it('lets the camera find the ground where the floor opens before any is there', () => {
  const map = fakeMap(false, { height: 0 })
  swap(map, true)
  expect([map.source.serialize().tiles[0], map.clamped()]).toEqual([OPEN, true])
})

it('takes the ground away from a source that has not loaded yet', () => {
  const map = fakeMap(false, { height: 0, listed: false })
  swap(map, true)
  expect(map.source.tiles?.[0]).toBe(OPEN)
})
