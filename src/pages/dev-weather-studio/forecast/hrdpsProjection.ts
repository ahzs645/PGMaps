import type { ForecastGrid } from './types'

// ECCC continental HRDPS RLatLon0.0225, GRIB2 template 3.1, no axial twist.
// Inputs have i increasing east, j increasing north, and grid-relative wind
// (scan mode 0x40, resolutionAndComponentFlags & 0x08). Validate in decoder.
// The first longitude 345.178780° unwraps to -14.821220°. The final point
// in the header is rounded by a few microdegrees. Use the stated increments.
const nx = 2540
const ny = 1290
const dx = 0.0225
const x0 = -14.82122
const y0 = -12.302501
const rad = Math.PI / 180
const poleLng = 245.305142
const tilt = (90 - 36.08852) * rad
const sinTilt = Math.sin(tilt)
const cosTilt = Math.cos(tilt)

function snap(x: number) {
  // Remove round-off only. Zero-weight neighbours should not create holes.
  const nearest = Math.round(x)
  return Math.abs(x - nearest) < 1e-8 ? nearest : x
}

/** Fractional column and row on the original south-first grid. */
export function hrdpsIndex(lng: number, lat: number): [number, number] | null {
  if (!(lat >= -90 && lat <= 90 && Number.isFinite(lng))) return null
  // Unit vector in a frame whose prime meridian contains the southern pole.
  const delta = (lng - poleLng) * rad
  const xy = Math.cos(lat * rad)
  const a = xy * Math.cos(delta)
  const b = xy * Math.sin(delta)
  const c = Math.sin(lat * rad)
  // Rotate around the local east axis, then recover native angles.
  const lonR = Math.atan2(b, a * cosTilt + c * sinTilt) / rad
  const latR = Math.asin(c * cosTilt - a * sinTilt) / rad
  const i = snap((lonR - x0) / dx)
  const j = snap((latR - y0) / dx)
  return i >= 0 && i <= nx - 1 && j >= 0 && j <= ny - 1 ? [i, j] : null
}

/** Rotate each contributing wind into local true east/north before
 * bilinear interpolation. Missing wind masks the pair, independently
 * of pressure, and missing pressure masks only pressure. */
export function projectHrdps(grid: ForecastGrid, gridU: Float32Array, gridV: Float32Array, pressurePa: Float32Array) {
  if (gridU.length !== nx * ny || gridV.length !== nx * ny || pressurePa.length !== nx * ny)
    throw new Error('Incomplete HRDPS source grid.')
  const { width, height, west, east, north, south } = grid
  const u = new Float32Array(width * height).fill(NaN)
  const v = new Float32Array(u.length).fill(NaN)
  const pressure = new Float32Array(u.length).fill(NaN)
  for (let row = 0; row < height; row++) {
    const lat = north - (row * (north - south)) / Math.max(1, height - 1)
    for (let col = 0; col < width; col++) {
      const lng = west + (col * (east - west)) / Math.max(1, width - 1)
      const index = hrdpsIndex(lng, lat)
      if (!index) continue
      const [x, y] = index
      const left = Math.floor(x),
        bottom = Math.floor(y)
      const fx = x - left,
        fy = y - bottom
      let eastWind = 0,
        northWind = 0,
        pa = 0
      for (let dj = 0; dj <= 1; dj++) {
        const j = bottom + dj
        const latR = (y0 + j * dx) * rad
        for (let di = 0; di <= 1; di++) {
          const w = (di ? fx : 1 - fx) * (dj ? fy : 1 - fy)
          if (!w) continue
          const i = left + di
          const n = j * nx + i
          const p = pressurePa[n]
          pa += Number.isFinite(p) ? w * p : NaN
          const ur = gridU[n],
            vr = gridV[n]
          if (!Number.isFinite(ur) || !Number.isFinite(vr)) {
            eastWind = northWind = NaN
            continue
          }
          // Sine and cosine of the true bearing of rotated north, both
          // multiplied by cos(earth latitude). Normalize as a pair.
          const lonR = (x0 + i * dx) * rad
          const s = sinTilt * Math.sin(lonR)
          const c = cosTilt * Math.cos(latR) - sinTilt * Math.sin(latR) * Math.cos(lonR)
          const weight = w / Math.hypot(s, c)
          eastWind += weight * (c * ur + s * vr)
          northWind += weight * (c * vr - s * ur)
        }
      }
      const k = row * width + col
      u[k] = eastWind
      v[k] = northWind
      pressure[k] = pa / 100
    }
  }
  return { u, v, pressure }
}
