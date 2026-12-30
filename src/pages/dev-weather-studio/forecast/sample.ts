import type { ForecastFrame, ForecastGrid } from './types'

/** Round off projection noise at exact sample locations, including the outermost row and column. */
function atNode(value: number) {
  const nearest = Math.round(value)
  return Math.abs(value - nearest) < 1e-9 ? nearest : value
}

/**
 * Bilinear interpolation. Never bridge holes in the available data (e.g. a below-ground pressure
 * level). A missing neighbour doesn't affect a sample on a grid line if its weight is exactly zero.
 */
export function sampleField(grid: ForecastGrid, values: Float32Array, lng: number, lat: number): number {
  const { west, east, north, south, width, height } = grid
  if (lng < west || lng > east || lat < south || lat > north) return NaN
  const x = atNode(((lng - west) * (width - 1)) / (east - west))
  const y = atNode(((north - lat) * (height - 1)) / (north - south))
  const col = Math.floor(x)
  const row = Math.floor(y)
  const dx = x - col
  const dy = y - row
  const i = row * width + col
  const a = dx === 0 ? values[i] : values[i] * (1 - dx) + values[i + 1] * dx
  if (dy === 0) return a
  const j = i + width
  const b = dx === 0 ? values[j] : values[j] * (1 - dx) + values[j + 1] * dx
  return a * (1 - dy) + b * dy
}

/** Interpolate east and north components together. Opposing winds can cancel
 * between grid nodes even when all four source speeds are high. */
export function sampleWind(frame: Pick<ForecastFrame, 'grid' | 'u' | 'v'>, lng: number, lat: number) {
  const u = sampleField(frame.grid, frame.u, lng, lat)
  const v = sampleField(frame.grid, frame.v, lng, lat)
  if (!Number.isFinite(u) || !Number.isFinite(v)) return null
  // Converting opposing compass bearings to components can leave a sin(π)
  // residue. Do not assign a direction to a calm result because of roundoff.
  return Math.abs(u) < 1e-12 && Math.abs(v) < 1e-12 ? { u: 0, v: 0 } : { u, v }
}

/** Source components in m/s. Also used in the per-pixel raster loop. */
export function windSpeedKmh(u: number, v: number) {
  return Math.sqrt(u * u + v * v) * 3.6
}
