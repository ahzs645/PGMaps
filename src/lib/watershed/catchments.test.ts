import { describe, expect, it } from 'vitest'
import { catchmentChangeFromFeatures, delineateCatchment, type DrainageGrid } from './catchments'
import { MISSING, OUTLET } from './flow'

const grid: DrainageGrid = { width: 5, height: 5, cellM: 10, origin: [-20, 20] }
const identity = (point: [number, number]) => point
const existing = new Int8Array(25).fill(OUTLET)
existing[11] = 0 // west neighbour drains east into cell 12
const design = new Int8Array(25).fill(OUTLET)
design[13] = 4 // east neighbour drains west into cell 12
function trace(surface: 'existing' | 'design', after = design) {
  const beforeSelected = surface === 'existing'
  return delineateCatchment(
    grid,
    beforeSelected ? existing : after,
    new Float64Array(25),
    { surface, coordinate: [0, 0], snapRadiusM: 0 },
    identity,
    identity,
    undefined,
    beforeSelected ? after : existing,
  )
}

describe('a single outlet on two routing surfaces', () => {
  it('counts exchanged ground even when total area is unchanged, in either selection order', () => {
    const expected = {
      existingAreaHa: 0.02,
      designAreaHa: 0.02,
      gainedHa: 0.01,
      lostHa: 0.01,
      overlapFraction: 1 / 3,
      comparisonTruncated: false,
    }
    expect(trace('existing').change).toEqual(expected)
    expect(trace('design').change).toEqual(expected)
    expect(trace('existing', existing).change).toMatchObject({ overlapFraction: 1, gainedHa: 0, lostHa: 0 })
  })
  it('flags the opposite surface alone reaching a boundary or a gap and skips an unsupported outlet', () => {
    const other = design.slice()
    other[14] = 4
    const result = trace('existing', other)
    expect(result.feature.properties.truncated).toBe(false)
    expect(result.change).toMatchObject({ comparisonTruncated: true, designAreaHa: 0.03, gainedHa: 0.02 })
    other[14] = MISSING
    expect(trace('existing', other).change?.comparisonTruncated).toBe(true)
    other[12] = MISSING
    expect(trace('existing', other).change).toBeUndefined()
    expect(() => trace('existing', other.slice(1))).toThrow()
  })
  it('reads portable evidence and tolerates records without valid comparison data', () => {
    const change = trace('existing').change!
    const read = (values: object) =>
      catchmentChangeFromFeatures([
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [0, 0] },
          properties: { role: 'pour-point', ...values },
        },
      ])
    expect(read(change)).toEqual(change)
    expect(read({})).toBeUndefined()
    expect(read({ ...change, gainedHa: -1 })).toBeUndefined()
    expect(read({ ...change, overlapFraction: 1.5 })).toBeUndefined()
    expect(read({ ...change, comparisonTruncated: 'false' })).toBeUndefined()
  })
})
