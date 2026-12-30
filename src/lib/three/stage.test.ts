import { afterEach, expect, it, vi } from 'vitest'
import type { WebGLRenderer } from 'three'
import { disposeParts, frameLoop, sizeRenderer, viewPoint } from './stage'

afterEach(() => vi.unstubAllGlobals())

it('draws once for several requests, again when the drawing asks, and never after it stops', () => {
  const queue: FrameRequestCallback[] = []
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => queue.push(callback))
  vi.stubGlobal('cancelAnimationFrame', () => {})
  let again = true
  const draw = vi.fn(() => {
    if (again) loop.request()
    again = false
  })
  const loop = frameLoop(draw)
  loop.request()
  loop.request()
  expect(queue).toHaveLength(1)
  queue.shift()!(10)
  expect(draw).toHaveBeenCalledWith(10)
  expect(queue).toHaveLength(1)
  queue.shift()!(20)
  loop.stop()
  loop.request()
  expect(queue).toHaveLength(0)
})

it('limits a drawing buffer by its ratio and by its pixels', () => {
  vi.stubGlobal('devicePixelRatio', 3)
  const renderer = { setPixelRatio: vi.fn(), setSize: vi.fn() } as unknown as WebGLRenderer
  expect(sizeRenderer(renderer, 400, 300)).toBe(2)
  expect(sizeRenderer(renderer, 2000, 1000, 2, 2_000_000)).toBe(1)
  expect(renderer.setSize).toHaveBeenLastCalledWith(2000, 1000, false)
})

it('reads the corners and the middle of a view', () => {
  expect(viewPoint(0, 0, 200, 100).toArray()).toEqual([-1, 1])
  expect(viewPoint(200, 100, 200, 100).toArray()).toEqual([1, -1])
  expect(viewPoint(100, 50, 200, 100).toArray()).toEqual([0, 0])
})

it('lets go of every geometry and material', () => {
  const dispose = vi.fn()
  disposeParts([
    { geometry: { dispose }, material: { dispose } },
    { geometry: { dispose }, material: [{ dispose }, { dispose }] },
  ])
  expect(dispose).toHaveBeenCalledTimes(5)
})
