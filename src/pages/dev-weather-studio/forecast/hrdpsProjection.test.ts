import { describe, expect, it } from 'vitest'
import { hrdpsIndex, projectHrdps } from './hrdpsProjection'

const nx = 2540
const cells = nx * 1290
const point = (lng: number, lat: number) => ({ width: 1, height: 1, west: lng, east: lng, north: lat, south: lat })

// Position references produced independently by pyproj 3.8 (CF rotated pole,
// 36.088520° N, 65.305142° E, R = 6371229 m). U/V/pressure samples below
// are from ECCC HRDPS RLatLon0.0225, 2026-12-29 12 UTC +010 h, via Dynamical,
// decoded with ecCodes 2.50.2. Contains information licensed under the
// Open Government Licence – Canada.
describe('HRDPS rotated continental grid', () => {
  it('locates Canadian sites on the south-first native grid without extrapolation', () => {
    for (const [lng, lat, i, j] of [
      [-122.749, 53.9114, 448.3207198, 558.7306723], // Prince George
      [-123.1187, 49.2834, 414.3141255, 355.6115777], // Vancouver
      [-135.056, 60.721, 218.7023444, 912.8529867], // Whitehorse
      [-97.1384, 49.8951, 1157.2421393, 430.1250838], // Winnipeg
      [-79.3832, 43.6532, 1760.4094022, 367.0656449], // Toronto
      [-68.52, 63.75, 1521.7706876, 1271.5547827], // Iqaluit
      [-52.7126, 47.5615, 2314.752263, 1003.9081307], // St. John's
      [-133.62951951936924, 39.62603382966516, 0, 0],
      [-40.70856570711126, 47.87645865776724, 2539, 1289],
    ]) {
      const xy = hrdpsIndex(lng, lat)
      expect(xy?.[0]).toBeCloseTo(i, 6)
      expect(xy?.[1]).toBeCloseTo(j, 6)
    }
    expect(hrdpsIndex(-62.3, 82.5)).toBeNull()
    expect(hrdpsIndex(-117.1611, 32.7157)).toBeNull()
    expect(hrdpsIndex(-123, NaN)).toBeNull()
  })

  it('projects native winds and pascals to east, north and hPa on a north-first target', () => {
    const u = new Float32Array(cells)
    const v = new Float32Array(cells)
    const p = new Float32Array(cells)
    // Original message order for each 2×2 patch is SW, SE, NW, NE.
    const patch = (i: number, j: number, us: number[], vs: number[], ps: number[]) => {
      const start = j * nx + i
      for (const [k, offset] of [0, 1, nx, nx + 1].entries()) {
        u[start + offset] = us[k]
        v[start + offset] = vs[k]
        p[start + offset] = ps[k]
      }
    }
    patch(
      448,
      558,
      [-0.49801025, -0.43551025, -0.52301025, -0.32301027],
      [-0.67116702, -0.621167, -0.58366698, -0.67116702],
      [99232.2421875, 99228.2421875, 99236.2421875, 99236.2421875],
    )
    patch(
      414,
      355,
      [-3.06051016, -2.79801035, -4.26051044, -5.61051035],
      [0.01633301, 0.00383301, -0.57116699, -1.28366697],
      [98676.2421875, 98680.2421875, 98668.2421875, 98672.2421875],
    )
    const target = { width: 2, height: 2, west: -123.1187, east: -122.749, north: 53.9114, south: 49.2834 }
    const result = projectHrdps(target, u, v, p)
    // References use PROJ inverse azimuth of native north at each node.
    expect(result.u[1]).toBeCloseTo(-0.3904444, 6)
    expect(result.v[1]).toBeCloseTo(-0.6719667, 6)
    expect(result.pressure[1]).toBeCloseTo(992.34819, 3)
    expect(result.u[2]).toBeCloseTo(-3.9361784, 6)
    expect(result.v[2]).toBeCloseTo(-0.9553719, 6)
    expect(result.pressure[2]).toBeCloseTo(986.72606, 3)

    // A vector gap blocks both components. Neither it nor a pressure gap
    // should damage the independently supported field.
    u[558 * nx + 448] = NaN
    p[355 * nx + 414] = NaN
    const gaps = projectHrdps(target, u, v, p)
    expect(gaps.u[1]).toBeNaN()
    expect(gaps.v[1]).toBeNaN()
    expect(gaps.pressure[1]).toBe(result.pressure[1])
    expect(gaps.u[2]).toBe(result.u[2])
    expect(gaps.v[2]).toBe(result.v[2])
    expect(gaps.pressure[2]).toBeNaN()
  })

  it('agrees with WIND and WDIR near Halifax, ignoring only zero-weight neighbours', () => {
    const u = new Float32Array(cells)
    const v = new Float32Array(cells)
    const p = new Float32Array(cells)
    const k = 682 * nx + 2156
    u[k] = -4.62301016
    v[k] = 8.09133339
    p[k] = 100540.2421875
    for (const field of [u, v, p]) field[k + 1] = field[k + nx] = field[k + nx + 1] = NaN
    const target = point(-63.56918975618231, 44.64505250690615)
    const result = projectHrdps(target, u, v, p)
    const direction = ((Math.atan2(-result.u[0], -result.v[0]) * 180) / Math.PI + 360) % 360
    // The raw grid-relative direction is 150.26°, nearly 39° off true.
    expect(direction).toBeCloseTo(189.3, 1)
    expect(Math.hypot(result.u[0], result.v[0])).toBeCloseTo(9.32, 2)
    expect(result.pressure[0]).toBeCloseTo(1005.40242, 3)
    const outside = projectHrdps(point(-62.3, 82.5), u, v, p)
    expect([outside.u[0], outside.v[0], outside.pressure[0]]).toEqual([NaN, NaN, NaN])
    expect(() => projectHrdps(target, u.subarray(1), v, p)).toThrow(/Incomplete/)
  })
})
