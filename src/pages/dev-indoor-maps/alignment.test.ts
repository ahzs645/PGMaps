import { describe, it, expect } from 'vitest'
import { city, fitCampus, original } from './alignment'

describe('UNBC campus placement', () => {
  it('matches the named City feature and holds six other corners out of the fit', () => {
    expect(city.properties).toMatchObject({
      OBJECTID: 187676,
      GlobalID: 'bbbe5f17-0f96-423e-a5ba-8615fdddf742',
      Name: 'University of Northern British Columbia',
    })
    expect(city.properties?.Shape__Area).toBeCloseTo(25578.186, 3)
    const fit = fitCampus(original)
    expect(fit.stats.control.count).toBe(6)
    expect(fit.stats.check.count).toBe(6)
    expect(fit.stats.control.groundMetres.rmse).toBeCloseTo(0.66, 2)
    expect(fit.stats.check.groundMetres.rmse).toBeCloseTo(0.81, 2)
    expect(fit.stats.check.groundMetres.max).toBeLessThan(1.3)
    const checksMoved = original.points.map((p) =>
      p.role === 'check' ? { ...p, coordinate: [p.coordinate[0] + 0.001, p.coordinate[1]] as [number, number] } : p,
    )
    expect(fitCampus({ ...original, points: checksMoved }).matrix3857).toEqual(fit.matrix3857)
  })
  it('prevents a folded or unsupported draft from replacing a similarity fit', () => {
    expect(() => fitCampus({ ...original, transform: 'affine' })).toThrow()
    expect(() => fitCampus({ ...original, points: original.points.slice(0, 1) })).toThrow()
    expect(() => fitCampus({ ...original, source: { ...original.source, id: 'another-campus' } })).toThrow()
  })
})
