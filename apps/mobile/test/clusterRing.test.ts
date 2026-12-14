import { it, expect } from 'vitest'
import { toByteArray } from 'base64-js'
import { decode } from 'fast-png'
import { clusterRing } from '../src/maps/clusterRing'

it('draws proportional clockwise bands with a clear centre for native count labels', () => {
  const uri = clusterRing([0, 1, 3], ['#00ff00', '#ff0000', '#0000ff'])!
  const { width, data } = decode(toByteArray(uri.split(',')[1]))
  function pixel(x: number, y: number) {
    const i = (y * width + x) * 4
    return Array.from(data.slice(i, i + 4))
  }
  expect(pixel(60, 15)).toEqual([255, 0, 0, 255])
  expect(pixel(60, 65)).toEqual([0, 0, 255, 255])
  expect(pixel(15, 20)).toEqual([0, 0, 255, 255])
  expect(pixel(40, 40)[3]).toBe(0)
  expect(pixel(0, 0)[3]).toBe(0)
  expect(clusterRing([0], ['#ffffff'])).toBeUndefined()
  expect(clusterRing([1], [])).toBeUndefined()
})

it('reuses the same wedges across counts while keeping hazard and violation colours distinct', () => {
  const colors = ['#123456', '#ffffff', '#abcabc']
  const first = clusterRing([1, 0, 2], colors)
  expect(first).toBeDefined()
  expect(clusterRing([2, 0, 4], colors)).toBe(first)
  expect(clusterRing([1, 0, 2], colors.slice().reverse())).not.toBe(first)
  expect(clusterRing([1, 2, 0], colors)).not.toBe(first)
})
