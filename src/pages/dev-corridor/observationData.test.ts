import './surveyFixtures'
import { describe, expect, it } from 'vitest'
import { distanceKm } from '@pgmaps/geo-toolkit/calculations'
import {
  spans,
  poles,
  fittedLine,
  wireZ,
  detections,
  passCounts,
  passBuckets,
  perimeter,
  passes,
  area,
  fireId,
  observationDiagram,
  spanCenter,
} from './observationData'
import { readPoint } from './shell/handoff'
import type { Point } from './scenario'

it('frames each selected survey or pass independently of the later perimeter and the simulation clock', () => {
  for (const [i] of spans.entries()) {
    const params = new URLSearchParams(observationDiagram('lidar', i).split('?')[1])
    expect(params.get('view')).toBe('diagram')
    expect(params.get('radius')).toBe('150')
    expect(params.get('terrain')).toBe('1')
    expect(params.get('day')).toBe('2021-07-29')
    expect(distanceKm(readPoint(params)!, spanCenter(i))).toBeLessThan(0.0001)
  }
  for (const [i, pass] of passes.entries()) {
    const params = new URLSearchParams(observationDiagram('fire', i).split('?')[1])
    expect(params.get('name')).toContain('Pass ' + (i + 1))
    expect(params.get('radius')).toBe('1200')
    expect(params.get('day')).toBe(pass.time.slice(0, 10))
    expect(params.has('minute')).toBe(false)
    const centre = readPoint(params)!
    for (const axis of [0, 1])
      expect(centre[axis]).toBeCloseTo(pass.points.reduce((n, p) => n + p[axis], 0) / pass.points.length, 5)
  }
})

describe('LidarBC sample', () => {
  it('resolves five distinct candidate poles and adjacent spans in metres', () => {
    expect(poles).toHaveLength(5)
    expect(spans).toHaveLength(poles.length - 1)
    for (const [i, p] of poles.entries()) {
      expect(p.below).toBeGreaterThan(0)
      expect(p.offset).toBeGreaterThan(30)
      expect(p.offset).toBeLessThan(34)
      if (i === 0) continue
      const s = spans[i - 1]
      const length = distanceKm(poles[i - 1].point as Point, p.point as Point) * 1000
      expect(Math.abs(length - s.length)).toBeLessThan(0.5)
      expect(s.terrain[0]).toEqual(poles[i - 1].ground)
      expect(s.terrain[s.terrain.length - 1]).toEqual(p.ground)
      expect(s.wires).toHaveLength(3)
    }
  })
  it('preserves fitted attachment heights and sag on translated display terrain', () => {
    const shifted = poles.map((p, i) => p.ground + 100 + i)
    const beams = fittedLine(shifted, 2)
    const wires = beams.slice(poles.length * 2)
    expect(wires).toHaveLength(4 * 3 * 28)
    spans.forEach((span, i) =>
      span.wires.forEach((w, j) => {
        const start = (i * 3 + j) * 28
        const a = wires[start].a[2],
          b = wires[start + 27].b[2]
        expect(a).toBeCloseTo(w.z0 + 100 + i)
        expect(b).toBeCloseTo(w.z1 + 101 + i)
        expect((a + b) / 2 - wires[start + 13].b[2]).toBeCloseTo(w.sag)
        expect(wires[start].index).toBe(i)
        expect(wires[start].width).toBe(i === 2 ? 2 : 1.35)
      }),
    )
  })
  it('keeps fitting and held-out samples distinct and tracks observed bins', () => {
    const wires = spans.flatMap((s) => s.wires)
    expect(wires.reduce((n, w) => n + w.held, 0)).toBe(541)
    expect(wires.reduce((n, w) => n + w.training, 0)).toBe(1295)
    expect(Math.max(...wires.map((w) => w.medianError))).toBeLessThan(0.04)
    for (const s of spans) {
      const deviations = s.observed.flatMap((z, i) =>
        z === null ? [] : [Math.abs(z - wireZ(s.wires[1], (i + 0.5) / s.observed.length))],
      )
      expect(deviations.length).toBeGreaterThan(20)
      expect(Math.max(...deviations)).toBeLessThan(0.4)
    }
  })
})
describe('G30210 archive replay', () => {
  it('shows only detections available by the selected pass, including when rewinding', () => {
    expect([...passCounts.values()]).toEqual([2, 9, 1, 9, 3])
    expect(passBuckets.map((p) => p.label)).toEqual([
      'May 5, 21:04',
      'May 5, 21:53',
      'May 6, 05:29',
      'May 6, 10:04',
      'May 6, 10:56',
    ])
    for (const i of [0, 1, 2, 3, 4, 0]) {
      const { features } = detections(i)
      expect(features.length).toBe([2, 11, 12, 21, 24][i])
      expect(features.filter((f) => f.properties?.current)).toHaveLength(passes[i].points.length)
      expect(features.every((f) => f.properties?.pass <= i)).toBe(true)
    }
  })
  it('keeps the independently dated BC perimeter intact', () => {
    expect(fireId).toBe('G30210')
    expect(area).toBe(1006.4)
    const geometry = perimeter.features[0].geometry
    expect(geometry.type).toBe('MultiPolygon')
    for (const ring of geometry.coordinates.flat()) {
      expect(ring.length).toBeGreaterThanOrEqual(4)
      expect(ring[0]).toEqual(ring[ring.length - 1])
    }
  })
})
