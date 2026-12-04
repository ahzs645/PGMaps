import { describe, expect, it } from 'vitest'
import { organicHatchRecipe } from '@pgmaps/geo-toolkit/patterns'
import {
  hatchOctave,
  levelOrigin,
  mercator,
  ringFans,
  shaderHatchParams,
  WORLD_TILE_PX,
  HATCH_FRAGMENT,
} from './shaderHatch'

describe('shader hatch', () => {
  it('keeps a row between the recipe and twice it on screen, and hands over without a jump', () => {
    const band = 11
    for (let zoom = 3; zoom < 16; zoom += 0.037) {
      const { level, t } = hatchOctave(zoom, band)
      expect(t).toBeGreaterThanOrEqual(0)
      expect(t).toBeLessThan(1)
      const onScreen = (WORLD_TILE_PX * 2 ** zoom) / 2 ** level
      expect(onScreen).toBeGreaterThanOrEqual(band - 1e-9)
      expect(onScreen).toBeLessThan(2 * band + 1e-9)
      expect(onScreen).toBeCloseTo(band * 2 ** t, 9)
    }
    // Either side of a hand-over: the level below at t → 1 draws what the next draws at t = 0.
    const at = Math.log2((11 * 2 ** 14) / WORLD_TILE_PX)
    const before = hatchOctave(at - 1e-9, band)
    const after = hatchOctave(at + 1e-9, band)
    expect(after.level).toBe(before.level + 1)
    expect(before.t).toBeCloseTo(1, 6)
    expect(after.t).toBeCloseTo(0, 6)
  })

  it('splits a coordinate into whole rows and a part, exactly', () => {
    for (const x of [0.1234567890123, 0.5, 0.987654321]) {
      for (const level of [3, 12, 22, 28]) {
        const { whole, part } = levelOrigin(x, level)
        expect(Number.isInteger(whole)).toBe(true)
        expect(part).toBeGreaterThanOrEqual(0)
        expect(part).toBeLessThan(1)
        expect(whole + part).toBe(x * 2 ** level)
      }
    }
  })

  it('fans rings so a point is inside an odd number of triangles exactly when it is inside (even-odd)', () => {
    const outer: [number, number][] = [
      [-10, -10],
      [10, -10],
      [10, 10],
      [-10, 10],
      [-10, -10],
    ]
    const hole: [number, number][] = [
      [-5, -5],
      [-5, 5],
      [5, 5],
      [5, -5],
    ]
    const island: [number, number][] = [
      [-2, -2],
      [2, -2],
      [0, 3],
    ]
    const fans = ringFans([outer, hole, island], [0, 0])
    // Closed rings drop their repeated point: 4 + 4 + 3 points, 2 + 2 + 1 triangles.
    expect(fans.positions.length / 2).toBe(11)
    expect(fans.indices.length / 3).toBe(5)
    const p = (i: number) => [fans.positions[i * 2], fans.positions[i * 2 + 1]]
    const inTriangle = ([x, y]: number[], a: number[], b: number[], c: number[]) => {
      const s = (u: number[], v: number[]) => (v[0] - u[0]) * (y - u[1]) - (v[1] - u[1]) * (x - u[0])
      const [d1, d2, d3] = [s(a, b), s(b, c), s(c, a)]
      return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))
    }
    const parity = ([lng, lat]: [number, number]) => {
      const [mx, my] = mercator([lng, lat])
      let count = 0
      for (let i = 0; i < fans.indices.length; i += 3)
        if (inTriangle([mx, my], p(fans.indices[i]), p(fans.indices[i + 1]), p(fans.indices[i + 2]))) count++
      return count % 2 === 1
    }
    expect(parity([8, 0.3])).toBe(true) // land
    expect(parity([3, 3.7])).toBe(false) // the lake
    expect(parity([0.2, 0.1])).toBe(true) // the island in it
    expect(parity([12, 0.3])).toBe(false) // outside
  })

  it('reads the recipe: whole strokes to a row, so octaves nest, and patches from the patch size', () => {
    const patch = shaderHatchParams(
      organicHatchRecipe({ style: 'patch', spacing: 3, bandHeight: 11, color: '#88aa33', patch: { patchSize: 300 } }),
    )
    expect(patch.strokesPerBand).toBe(4)
    expect(patch.patchShift).toBe(5)
    expect(patch.color[0]).toBeCloseTo(0x88 / 255, 9)
    const contour = shaderHatchParams(organicHatchRecipe({ spacing: 3, bandHeight: 14 }))
    expect(contour.strokesPerBand).toBe(5)
    expect(contour.patchShift).toBe(6)
  })

  it('uses no word GLSL ES 3.00 reserves', () => {
    const code = HATCH_FRAGMENT.replace(/\/\/.*$/gm, '')
    expect(code).not.toMatch(/\b(half|input|output|filter|sizeof|cast|namespace|using|common|partition|active)\b/)
  })
})
