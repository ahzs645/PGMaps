import { describe, expect, it } from 'vitest'
import { NULL_COLOR } from '@pgmaps/geo-toolkit/map/map-styles'
import { computeCorrelation } from './correlation'
import { densityColors, withNoDataColor } from './lensColors'
import { formatMetricValue } from './metrics'
import { buildMetricRanges, type RegionMetricRow } from './scoring'
import { withoutUnmeasured } from './unmeasured'

const row = (id: string, metrics: Record<string, number>, counts: Record<string, number>) =>
  ({ region: { id, name: id }, metrics, counts }) as unknown as RegionMetricRow

describe('areas with nothing to measure', () => {
  const rows = withoutUnmeasured([
    // Nothing rated: the builder writes 0.
    row('none', { foodRiskScore: 0, restaurantDensity: 0 }, { restaurantRatedCount: 0 }),
    // Rated, and every one low hazard: a real 0.
    row('clean', { foodRiskScore: 0, restaurantDensity: 1 }, { restaurantRatedCount: 4 }),
    row('risky', { foodRiskScore: 0.5, restaurantDensity: 2 }, { restaurantRatedCount: 2 }),
    row('worst', { foodRiskScore: 1, restaurantDensity: 3 }, { restaurantRatedCount: 1 }),
  ])

  it('are left out of the correlation, while a measured zero stays in', () => {
    const { stats, points } = computeCorrelation(rows, 'restaurantDensity', 'foodRiskScore')
    expect(stats?.n).toBe(3)
    expect(points.map((point) => point.regionId)).toEqual(['clean', 'risky', 'worst'])
  })

  it('keep a real count of zero', () => {
    expect(rows[0].metrics.restaurantDensity).toBe(0)
  })

  it('are drawn as no data rather than as the lowest value', () => {
    const colors = densityColors('foodRiskScore', buildMetricRanges(rows), rows)
    expect(colors.none).toBe(NULL_COLOR)
    expect(colors.clean).not.toBe(NULL_COLOR)
    // The map falls back to a region's index colour, so a lens must name every region.
    expect(withNoDataColor(rows, { clean: '#123456' })).toEqual({
      none: NULL_COLOR,
      clean: '#123456',
      risky: NULL_COLOR,
      worst: NULL_COLOR,
    })
  })

  it('read as no data in figures', () => {
    expect(formatMetricValue('foodRiskScore', rows[0].metrics.foodRiskScore, true)).toBe('No data')
  })
})
