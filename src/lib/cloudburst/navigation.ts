import { clamp } from './model'

export const holdDelay = 260
export const tilt = 0.53
export const size = 193
// Keep the visible 192 intervals at full resolution. The extra samples
// come from the tiles already in memory, never from the runoff model.
export const border = 64
export const paddedSize = size + 2 * border
export const margin = border / (size - 1)
export const coverage = 1 + 2 * margin

export function startsPan(dx: number, dy: number, touch: boolean) {
  return Math.hypot(dx, dy) >= (touch ? 9 : 5)
}

// Undo the orthographic tilt and heading before moving the geographic
// centre opposite to the pointer. Use the scale at the start of the drag.
export function dragOffset(dx: number, dy: number, angle: number, scale: number) {
  const c = Math.cos(angle),
    s = Math.sin(angle)
  return { east: (-c * dx + (s * dy) / tilt) / scale, south: (-s * dx - (c * dy) / tilt) / scale }
}

// All vertices have the same fractional offset. A single set of bilinear
// weights slides both the heights and the shading without moving the slab.
export function slideGrid(
  east: number,
  south: number,
  heights: Float32Array,
  lights: Float32Array,
  positions: Float32Array,
  shading: Float32Array,
) {
  const x = clamp(border + east * (size - 1), 0, 2 * border)
  const y = clamp(border + south * (size - 1), 0, 2 * border)
  const col = Math.min(Math.floor(x), 2 * border - 1)
  const row = Math.min(Math.floor(y), 2 * border - 1)
  const u = x - col,
    v = y - row
  const a = (1 - u) * (1 - v),
    b = u * (1 - v),
    c = (1 - u) * v,
    d = u * v
  for (let j = 0, i = 0; j < size; j++) {
    let k = (row + j) * paddedSize + col
    for (let n = 0; n < size; n++, k++, i++) {
      const m = k + paddedSize
      positions[3 * i + 1] = a * heights[k] + b * heights[k + 1] + c * heights[m] + d * heights[m + 1]
      shading[i] = a * lights[k] + b * lights[k + 1] + c * lights[m] + d * lights[m + 1]
    }
  }
}
