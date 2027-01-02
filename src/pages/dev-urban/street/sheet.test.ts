import { describe, expect, it } from 'vitest'
import { streetModel } from './model'
import { makeZone, maxZones, presetProfile } from './profile'
import { sectionFrame } from './projection'
import { papers, streetDrawing, streetSheet } from './sheet'

describe('street sheets', () => {
  it('prints the complete section without the moving plan inset and preserves the requested ratio', () => {
    const profile = presetProfile()
    const drawing = streetDrawing('section', profile, streetModel(profile, true))
    const screen = sectionFrame(profile, 0.8)
    expect(screen.height - drawing.heightM).toBeCloseTo(screen.planHeight)
    const sheet = streetSheet(profile, drawing, 'A3', 'landscape')
    const fit = sheet.scales.find((scale) => scale.denominator === 100)!
    expect(fit.fits).toBe(true)
    expect(fit.widthMm).toBeCloseTo(379)
    expect(fit.mmPerMetre * sheet.used).toBeCloseTo(240)
    expect(fit.scaleBar.widthMm).toBeCloseTo(50)
    expect(sheet.labels).toHaveLength(profile.bands.length)
    expect(
      streetSheet(profile, drawing, 'A4', 'landscape').scales.find((scale) => scale.denominator === 100)!.fits,
    ).toBe(false)
  })

  it('uses the projected plan extent, including façades, and reserves dimensions on both axes', () => {
    const profile = presetProfile()
    const drawing = streetDrawing('plan', profile, streetModel(profile, true))
    expect(drawing.widthM).toBeGreaterThan(profile.length)
    expect(drawing.heightM).toBeGreaterThan(profile.width)
    const sheet = streetSheet(profile, drawing, 'A3', 'portrait')
    const scale = sheet.scales.find((scale) => scale.denominator === 200)!
    expect(scale.fits).toBe(true)
    expect(scale.mmPerMetre * sheet.used).toBeCloseTo(120)
    expect(scale.mmPerMetre * profile.length).toBeCloseTo(160)
    expect(scale.x + scale.widthMm + 9).toBeLessThan(sheet.page.widthMm - 9)
    expect(scale.y + scale.heightMm + 9).toBeLessThan(sheet.legendY)
  })

  it('provides a complete scale option and legible key for maximum-width streets on every supported paper', () => {
    const profile = presetProfile()
    profile.bands = Array.from({ length: maxZones }, () => makeZone('twoWay', 1, 12))
    profile.length = 80
    profile.width = 240
    profile.left = profile.right = { floors: 10, use: 'office', setback: 15 }
    profile.utilities = (['storm', 'sewer', 'power', 'water', 'telecom'] as const).map((kind, i) => ({
      kind,
      fraction: (i + 1) / 6,
      depth: 5,
    }))
    const model = streetModel(profile, false)
    for (const view of ['section', 'plan'] as const) {
      const drawing = streetDrawing(view, profile, model)
      for (const paper of papers) {
        for (const orientation of ['landscape', 'portrait'] as const) {
          const sheet = streetSheet(profile, drawing, paper, orientation)
          expect(sheet.labels).toHaveLength(25)
          expect(sheet.scales.some((scale) => scale.fits)).toBe(true)
          for (const fit of sheet.scales.filter((s) => s.fits)) {
            expect(fit.x).toBeGreaterThanOrEqual(14)
            expect(fit.y).toBeGreaterThanOrEqual(35)
            expect(fit.y + fit.heightMm).toBeLessThan(sheet.legendY)
          }
        }
      }
    }
  })
})
