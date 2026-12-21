import { describe, expect, it } from 'vitest'
import { border, dragOffset, margin, paddedSize, size, slideGrid, startsPan, tilt } from './navigation'

describe('Cloudburst dragging', () => {
  it('tolerates a little more wobble under a finger than under a mouse', () => {
    expect(startsPan(2, 2, false)).toBe(false)
    expect(startsPan(-3, 4, false)).toBe(true)
    expect(startsPan(-3, 4, true)).toBe(false)
    expect(startsPan(-9, 0, true)).toBe(true)
  })

  it('keeps the grabbed feature under the pointer at any heading', () => {
    for (const angle of [0, -0.25, Math.PI / 2, 2.3]) {
      const { east, south } = dragOffset(58, -30, angle, 440)
      const c = Math.cos(angle),
        s = Math.sin(angle)
      expect(-440 * (c * east + s * south)).toBeCloseTo(58)
      expect(-440 * tilt * (c * south - s * east)).toBeCloseTo(-30)
    }
  })

  it('slides the mesh and its light together, including fractional and extreme offsets', () => {
    const height = Float32Array.from({ length: paddedSize ** 2 }, (_, i) => i)
    const light = height.map((h) => h * 0.5)
    const xyz = new Float32Array(3 * size ** 2)
    const shading = new Float32Array(size ** 2)
    for (const [x, y] of [
      [0, 0],
      [0.5, -1.25],
      [-border, border],
      [border, -border],
      [border, border],
      [0, 0],
    ]) {
      slideGrid(x / (size - 1), y / (size - 1), height, light, xyz, shading)
      for (const i of [0, 1, 370, size ** 2 - 1]) {
        const expected = (Math.floor(i / size) + border + y) * paddedSize + (i % size) + border + x
        expect(xyz[i * 3 + 1]).toBeCloseTo(expected)
        expect(shading[i]).toBeCloseTo(expected * 0.5)
      }
    }
    slideGrid(-10, margin + 1, height, light, xyz, shading)
    expect(xyz[1]).toBe(2 * border * paddedSize)
  })
})
