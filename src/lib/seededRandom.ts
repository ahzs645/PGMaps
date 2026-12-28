/**
 * Numbers from 0 up to 1 that are the same every time for a seed (mulberry32, a small public-domain 32-bit
 * generator), for anything drawn or sampled "at random" that has to come out the same on the next visit. Not for
 * keys or ids. Only the seed's low 32 bits count.
 */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
