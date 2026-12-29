import { seededRandom } from '@/lib/seededRandom'
import { mix } from '../../core/route'

// Smooth, stationary patches for outcrops, drifts and colour variation.
// All lookups use world positions, so a chapter revisit has the same soil.
const rng = seededRandom(6017)
const grid = new Float32Array(256 * 256).map(() => 2 * rng() - 1)
const sample = (x: number, z: number) => grid[(x & 255) + ((z & 255) << 8)]
const fade = (t: number) => t * t * (3 - 2 * t)
export function field(x: number, z: number) {
  const i = Math.floor(x),
    j = Math.floor(z)
  const u = fade(x - i),
    v = fade(z - j)
  return mix(mix(sample(i, j), sample(i + 1, j), u), mix(sample(i, j + 1), sample(i + 1, j + 1), u), v)
}
