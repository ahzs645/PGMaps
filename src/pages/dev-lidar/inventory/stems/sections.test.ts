import { describe, expect, it } from 'vitest'
import { fitStem, type Sample } from './sections'
import { scanCsv } from './scan'

const levels = [1, 1.3, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6]
function tube(degrees = 0, bend = 0, count = 80, arc = 360, noise = 0) {
  const pts: Sample[] = []
  const slope = Math.tan((degrees * Math.PI) / 180)
  let state = 101
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32 - 0.5
  for (const level of levels)
    for (let j = 0; j < count; j++) {
      const z = level + random() * noise * 0.098
      const t = (z - 1) / 5
      const x = slope * (z - 1) + 4 * bend * t * (1 - t)
      const local = slope + (4 * bend * (1 - 2 * t)) / 5
      const phi = (((arc * Math.PI) / 180) * j) / count
      pts.push([
        430000 + x + 0.15 * Math.cos(phi) * Math.hypot(1, local) + noise * random() * 0.006,
        5900000 + 0.15 * Math.sin(phi) + noise * random() * 0.006,
        z,
      ])
      if (noise && j % 5 === 0) pts.push([430000 + x + random() * 0.9, 5900000 + random() * 0.9, z])
    }
  return pts
}

describe('Independent lower stem sections', () => {
  it('fits a vertical 30 cm trunk in metre coordinates without inventing a bearing', () => {
    const fit = fitStem(tube(), 'Matched scan')
    expect(fit.dbh).toBeCloseTo(30, 5)
    expect(fit.lean).toBeCloseTo(0, 6)
    expect(fit.bearing).toBeNull()
    expect(fit.sweep).toBeCloseTo(0, 5)
    expect(fit.curvature).toBeCloseTo(0, 6)
    expect(fit.sections).toHaveLength(12)
    expect(fit.sections[1].inliers).toBe(80)
    expect(fit.sections[1].spanDeg).toBeCloseTo(355.5, 4)
  })
  it('separates a 12 degree lean from a 20 cm bend under noise and clutter', () => {
    const cloud = tube(12, 0.2, 80, 360, 1)
    const fit = fitStem(cloud, 'Matched scan')
    expect(fit.dbh).not.toBeNull()
    expect(Math.abs(fit.dbh! - 30)).toBeLessThan(1.5)
    expect(Math.abs(fit.lean! - 12)).toBeLessThan(0.2)
    expect(fit.bearing).toBeCloseTo(90, 0)
    expect(fit.sweep).toBeCloseTo(20, 0)
    expect(fit.curvature).toBeCloseTo(0.064 * Math.cos(Math.PI / 15) ** 3, 2)
    expect(fitStem(cloud.reverse(), 'Matched scan')).toEqual(fit)
  })
  it('withholds sparse, one-sided, collinear and unassigned measurements', () => {
    for (const samples of [tube(4, 0, 8), tube(0, 0, 100, 90), tube().map(([x, , z]) => [x, 0, z] as Sample), []]) {
      expect(fitStem(samples, 'Matched scan')).toMatchObject({ dbh: null, lean: null, curvature: null, sweep: null })
    }
    expect(fitStem(tube(), 'Crown footprint')).toMatchObject({ dbh: null, lean: null, nearBreast: 80 })
  })
  it('rejects a rotated one-sided arc even when it touches nine sector bins', () => {
    for (const span of [165, 180]) {
      const points: Sample[] = []
      for (const z of levels)
        for (let i = 0; i < 120; i++) {
          const phi = ((19 + (span * i) / 119) * Math.PI) / 180
          points.push([0.2 * Math.cos(phi), 0.2 * Math.sin(phi), z])
        }
      expect(fitStem(points, 'Matched scan')).toMatchObject({ dbh: null, lean: null, sections: [] })
    }
  })
  it('requires agreement across two widths, neighbouring sections and a continuous axis', () => {
    const points = tube()
    const confusing = points
      .filter((p) => p[2] === 1.3)
      .flatMap(
        ([x, y]) =>
          [
            [x + 0.3, y, 1.36],
            [x + 0.3, y, 1.37],
          ] as Sample[],
      )
    const fit = fitStem([...points, ...confusing], 'Instance')
    expect(fit.dbh).toBeNull()
    expect(fit.lean).toBeCloseTo(0)
    const gap = fitStem(
      points.filter((p) => p[2] !== 3 && p[2] !== 3.5),
      'Predicted stem',
    )
    expect(gap.dbh).toBeCloseTo(30)
    expect(gap.lean).toBeNull()
    expect(
      fitStem(
        points.filter((p) => p[2] !== 6),
        'Matched scan',
      ).lean,
    ).toBeNull()
    expect(
      fitStem(
        points.map(([x, y, z]) => [x + (z === 4 ? 1 : 0), y, z]),
        'Matched scan',
      ).lean,
    ).toBeNull()
    expect(
      fitStem(
        points.filter((p) => p[2] !== 1.5),
        'Matched scan',
      ).dbh,
    ).toBeNull()
  })
  it('uses the inclusive 30 cm count band independently of actual fitting slices', () => {
    expect(
      fitStem(
        [1.149, 1.15, 1.45, 1.451].map((z) => [1, 2, z]),
        'Instance',
      ).nearBreast,
    ).toBe(2)
  })
})

it('matches normalized single and multi-stem CSV by explicit identity and drops duplicates', () => {
  const ids = new Set(['run:other:1-1:3', 'run:base:1-1:3'])
  const [a, b] = [...ids]
  const xyz = tube().map((p) => p.join(','))
  const text = 'x_m,y_m,height_m\n' + xyz.join('\n')
  expect(scanCsv('"x_m","y_m","height_m"\r\n"1","2","1.3"', ids, a)[a].nearBreast).toBe(1)
  expect(scanCsv(text, ids, a)[a].dbh).toBeCloseTo(30)
  expect(scanCsv(text, undefined, 'T1').T1.dbh).toBeCloseTo(30)
  expect(() => scanCsv('id,x_m,y_m,height_m\nT1,0,0,1.3', undefined, 'T1')).toThrow('one selected tree')
  const both = scanCsv(
    'id,x_m,y_m,height_m\n' + [...xyz.map((p) => a + ',' + p), ...Array(20).fill(b + ',1,2,1.30')].join('\n'),
    ids,
  )
  expect(both[a].dbh).toBeCloseTo(30)
  expect(both[b]).toMatchObject({ nearBreast: 1, dbh: null })
  expect(() => scanCsv(text, ids)).toThrow('Select')
  expect(() => scanCsv('id,x_m,y_m,height_m\n3,0,0,1.3', ids)).toThrow('Unmatched')
  expect(() => scanCsv('x_m,y_m,height_m\n1,,1.3', ids, a)).toThrow('coordinates')
  expect(() => scanCsv('x_m,y_m,height_m\n1,2,748', ids, a)).toThrow('metre')
})
