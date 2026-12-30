/**
 * How alike two photos look at a glance: which colours are where, and what is lighter than the rest. It costs next to
 * nothing, so it puts the photos in the order that is worth comparing point by point (`alike.ts`), which takes the
 * better part of a second each. Of 485 matched campus photos with another taken within 6 m of them that looks the same
 * way, 96% had such a one among the 60 likeliest by this; of 123 where it is from another day, 93%. No DOM.
 */
const CELLS = 8
const PARTS = 4

export type Glance = Float32Array

export function glanceOf({ data, width, height }: Pick<ImageData, 'data' | 'width' | 'height'>): Glance {
  const sums = new Float64Array(CELLS * CELLS * 3)
  const counts = new Float64Array(CELLS * CELLS)
  // A few hundred places in each cell are enough.
  const step = Math.max(1, Math.floor(Math.min(width, height) / (CELLS * 16)))
  for (let y = 0; y < height; y += step)
    for (let x = 0; x < width; x += step) {
      const cell = Math.floor((y * CELLS) / height) * CELLS + Math.floor((x * CELLS) / width)
      const at = 4 * (y * width + x)
      for (let k = 0; k < 3; k++) sums[3 * cell + k] += data[at + k] / 255
      counts[cell]++
    }
  const light = Float64Array.from(counts, (count, cell) => {
    const [r, g, b] = [0, 1, 2].map((k) => (sums[3 * cell + k] /= Math.max(1, count)))
    return (r + g + b) / 3
  })
  const mean = light.reduce((sum, one) => sum + one, 0) / light.length
  const out = new Float32Array(CELLS * CELLS * PARTS)
  for (let cell = 0; cell < light.length; cell++) {
    // The hue without how bright the day was, and the light beside the picture's own.
    const all = 3 * light[cell] + 0.05
    for (let k = 0; k < 3; k++) out[PARTS * cell + k] = sums[3 * cell + k] / all
    out[PARTS * cell + 3] = 0.7 * (light[cell] - mean)
  }
  const middle = out.reduce((sum, one) => sum + one, 0) / out.length
  let size = 0
  for (let i = 0; i < out.length; i++) size += (out[i] -= middle) ** 2
  const scale = 1 / (Math.sqrt(size) || 1)
  return out.map((one) => one * scale)
}

/** 1 for the same picture, and less the less alike they are. */
export const likeness = (a: Glance, b: Glance) => a.reduce((sum, one, i) => sum + one * b[i], 0)
