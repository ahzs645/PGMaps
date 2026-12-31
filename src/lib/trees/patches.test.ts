import { describe, expect, it } from 'vitest'
import { seededRandom } from '../seededRandom'
import { patchValue, patchVariants } from './patches'

describe('ground patches', () => {
  it('reproduces the DemoForest1 noise field in metres, including negative coordinates', () => {
    // Reference samples from src/math.js at d696024e.
    expect(patchValue(6.5, 6.5, 1304)).toBeCloseTo(0.202454179758206, 14)
    expect(patchValue(-1.2, -53.41, 9872)).toBeCloseTo(0.5892255559367132, 14)
    expect(patchValue(836.2, -43, 4527, 5.3)).toBeCloseTo(0.9192927219368809, 14)
    expect(patchValue(0.34, 0.93, 932881, 1.2)).toBeCloseTo(0.7217355763727401, 14)
  })

  it('meets smoothly across grid lines and follows a change of scale', () => {
    const h = 0.00001
    for (let x = -52; x <= 52; x += 13) {
      const v = patchValue(x, 4, 71)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1)
      expect(patchValue(x - h, 4, 71)).toBeCloseTo(v, 10)
      expect(patchValue(x + h, 4, 71)).toBeCloseTo(v, 10)
      expect(patchValue(2 * x, 8, 71, 26)).toBe(v)
    }
    expect(() => patchValue(1, 2, 3, 0)).toThrow(RangeError)
  })
})

function plant(x: number, z: number, size = 1, yaw = 0, rank = 0) {
  return { p: [x, 0, z] as const, size, yaw, rank }
}

function strip() {
  const rng = seededRandom(9091)
  return Array.from({ length: 140 }, () =>
    plant(3 + rng() * 10, -300 * rng(), 0.25 + rng() * 0.72, rng() * Math.PI * 2, rng()),
  )
}

describe('model choice within one recipe', () => {
  it('uses only the available model seeds', () => {
    const plants = strip()
    expect(patchVariants([], 3, 59)).toEqual([])
    expect(() => patchVariants(plants, 0, 59)).toThrow(RangeError)
    for (const n of [1, 2, 3, 4]) {
      const choices = patchVariants(plants, n, 59)
      expect(choices).toHaveLength(plants.length)
      expect(new Set(choices)).toEqual(new Set(Array.from({ length: n }, (_, i) => i)))
    }
  })

  it('separates close matches across cell boundaries, including diagonals', () => {
    const cluster = [plant(-0.3, -35.7), plant(0.2, -35.1), plant(0.6, -34.4), plant(-0.4, -34.1)]
    expect(new Set(patchVariants(cluster, 4, 17)).size).toBe(4)
  })

  it('prefers to reuse the seed of the less similar neighbour at the same distance', () => {
    const facing = patchVariants([plant(-2, 0), plant(2, 0, 1, Math.PI), plant(0, 0)], 2, 35)
    expect(facing[0]).not.toBe(facing[1])
    expect(facing[2]).toBe(facing[1])
    const sizes = patchVariants([plant(-2, 0, 0.21), plant(2, 0), plant(0, 0)], 2, 35)
    expect(sizes[0]).not.toBe(sizes[1])
    expect(sizes[2]).toBe(sizes[0])
  })

  it('keeps earlier ranks and their transforms when filling in the stand', () => {
    const full = strip()
    const sparse = full.filter((p) => p.rank < 0.49)
    const all = patchVariants(full, 4, 3)
    expect(patchVariants(sparse, 4, 3)).toEqual(all.filter((_, i) => full[i].rank < 0.49))
    expect(patchVariants(full, 4, 3)).toEqual(all)
    expect(patchVariants(full, 4, 4)).not.toEqual(all)
    expect(full).toEqual(strip())
  })

  it('ignores distant placements and vertical offsets', () => {
    const sites = [plant(0, 0), plant(1, 1), plant(2, 1)]
    const extra = [plant(35.5, 35.5), plant(-35.5, 0)]
    const moved = sites.map(({ p: [x, , z], ...rest }, i) => ({ p: [x, i * 100, z] as const, ...rest }))
    expect(patchVariants([...extra, ...moved], 4, 37).slice(2)).toEqual(patchVariants(sites, 4, 37))
  })

  it('reduces repeated pairs across 61 side views of the same 300 m strip', () => {
    const plants = strip()
    // Look along +X every five metres. Count pairs with distinguishable
    // projected bearings, before occlusion. Every comparison uses the same sites.
    function pairs(choices: number[]) {
      let matches = 0
      for (let z = -300; z <= 0; z += 5) {
        const visible: { bearing: number; model: number }[] = []
        for (const [i, plant] of plants.entries()) {
          const [x, , at] = plant.p
          const bearing = (at - z) / x
          if (Math.abs(bearing) > 0.7) continue
          for (const other of visible) {
            if (choices[i] === other.model && Math.abs(bearing - other.bearing) > 0.08) matches++
          }
          visible.push({ bearing, model: choices[i] })
        }
      }
      return matches
    }
    const single = pairs(plants.map(() => 0))
    const selected = pairs(patchVariants(plants, 4, 1304))
    // Independent uniform selection would average one match in four.
    expect(single).toBe(738)
    expect(selected).toBeLessThan(single / 5)
  })
})
