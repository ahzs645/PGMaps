import { describe, expect, it } from 'vitest'
import { bakedTreeMesh, bakeTreeView, viewCoverage } from './impostorBake'

describe('SmartImposter mature conifer branchlets', () => {
  for (const drawing of ['fir', 'spruce', 'pine', 'douglasFir'] as const) {
    it(`varies ${drawing} silhouettes while keeping a comparable projected crown area`, () => {
      const signatures = new Set<string>()
      for (const variant of [0, 1, 2]) {
        const coverage = (branchlets: boolean) => {
          const mesh = bakedTreeMesh(drawing, variant, { branchlets })
          if (branchlets) {
            const positions = mesh.attributes.positions.value
            expect(positions.length / 3).toBeLessThan(65536)
            expect(Math.max(...positions.filter((_, i) => i % 3 === 2))).toBeCloseTo(1)
            expect(mesh.indices.value.every((i) => i < positions.length / 3)).toBe(true)
          }
          const views = Array.from({ length: 8 }, (_, i) =>
            viewCoverage(bakeTreeView(mesh, drawing, (i * Math.PI) / 4, 96, 192), 0.45),
          )
          if (branchlets) signatures.add(views.join())
          return views.reduce((a, b) => a + b, 0) / views.length
        }
        const prior = coverage(false)
        const revised = coverage(true)
        expect(revised / prior).toBeGreaterThan(0.9)
        expect(revised / prior).toBeLessThan(1.1)
      }
      expect(signatures.size).toBe(3)
    })
  }
  it('leaves other drawings unchanged', () => {
    for (const drawing of ['spruceYoung', 'pineYoung', 'aspen', 'hemlock'] as const) {
      const original = bakedTreeMesh(drawing, 0)
      const updated = bakedTreeMesh(drawing, 0, { branchlets: true })
      expect(updated.attributes.positions.value).toEqual(original.attributes.positions.value)
    }
  })
})
