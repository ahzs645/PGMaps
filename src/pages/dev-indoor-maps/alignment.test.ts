import { describe, it, expect } from 'vitest'
import { city, fitCampus, mapVertices, original, pixel } from './alignment'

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
  it('puts GPU offsets at the same location as the point editor and keeps height vertical', () => {
    const fit = fitCampus(original)
    const [mx, my] = fit.forwardProjected(pixel(0, 0))
    const [east, north] = fit.forwardProjected(pixel(40, -195))
    const [x, y, z, r, g, b] = mapVertices(
      {
        positions: new Float32Array([40, 17, -195]),
        indices: new Uint32Array([0]),
        colors: new Uint8Array([0, 255, 128]),
        labels: [],
      },
      fit,
    )
    expect(mx + x * 40075016.68557849).toBeCloseTo(east, 4)
    expect(my - y * 40075016.68557849).toBeCloseTo(north, 4)
    expect(z * 40075016.68557849 * Math.cos((fit.forward(pixel(0, 0))[1] * Math.PI) / 180)).toBeCloseTo(17, 1)
    expect([r, g]).toEqual([0, 1])
    expect(b).toBeCloseTo(128 / 255, 6)
  })
  it('prevents a folded or unsupported draft from replacing a similarity fit', () => {
    expect(() => fitCampus({ ...original, transform: 'affine' })).toThrow()
    expect(() => fitCampus({ ...original, points: original.points.slice(0, 1) })).toThrow()
    expect(() => fitCampus({ ...original, source: { ...original.source, id: 'another-campus' } })).toThrow()
  })
})
