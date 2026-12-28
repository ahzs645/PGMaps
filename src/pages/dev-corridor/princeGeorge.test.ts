import './surveyFixtures'
import { describe, it, expect } from 'vitest'
import { princeGeorgeLine as line, gapMarkers, study } from './transmission'
import { pgConditions, locationAt, footprints, reading } from './scenario'

describe('Prince George mapped supports', () => {
  it('preserves the OSM route, physical spacing and the limits of the paired flights', () => {
    expect(line.supports).toHaveLength(25)
    expect(line.supports).toEqual(study.nodes.map((n) => n.point))
    expect(new Set(study.nodes.map((n) => n.id)).size).toBe(25)
    expect(line.lengthKm).toBeCloseTo(9.47, 1)
    expect(study.checks).toHaveLength(5)
    expect(study.spans).toHaveLength(4)
    expect(study.checks.every((s) => s.offset < 2.3 && s.repeat < 0.3)).toBe(true)
    expect(study.spans.flatMap((s) => s.bands)).toHaveLength(12)
    for (const [i, s] of study.spans.entries()) {
      expect(line.path[i].sag).toEqual(s.bands.map((b) => b.sag))
      expect(s.bands.every((w) => w.sag > 8 && w.sag < 22 && w.count > 100)).toBe(true)
    }
    expect(line.path[24].sag).toBeUndefined()
  })
  it('shows only sampled gaps and translates terrain without changing vertical separation', () => {
    const ground = line.path.map(() => 750)
    expect(study.spans.map((_, i) => gapMarkers(i, ground).length)).toEqual([45, 48, 16, 4])
    expect(gapMarkers(1, ground)[0].a[2] - gapMarkers(1, ground)[0].b[2]).toBeCloseTo(study.spans[1].gaps[0]!.gap)
    expect(gapMarkers(4, ground)).toEqual([])
    expect(gapMarkers(0, [null, 0])).toEqual([])
  })
  it('tracks the advancing scenario front with the map, clock and span colours', () => {
    const fire = pgConditions[0]
    for (const hour of [0, 9, 15, 24]) {
      const front = locationAt(fire, hour)
      const area = footprints(hour, pgConditions).features[0].geometry as GeoJSON.Polygon
      expect(area.coordinates[0].reduce((a, b) => (a[1] > b[1] ? a : b))).toEqual(front)
      expect(line.states[hour * 4].risks.has(5)).toBe(reading(fire, hour).risk !== 'Low')
    }
    expect(locationAt(fire, 15)[1]).toBeCloseTo(line.supports[7][1], 4)
    expect(line.states[36].risks.get(5)).toEqual([255, 88, 59, 255])
    expect(line.states[36].risks.get(4)).toBeUndefined()
  })
})
