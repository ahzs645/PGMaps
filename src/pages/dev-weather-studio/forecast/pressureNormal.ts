import { sampleField } from './sample'
import type { ForecastGrid } from './types'

const STEP = 6 * 3_600_000
const SOURCE = { west: -160.5, east: -99, north: 69, south: 33, width: 42, height: 25 }

interface PressureCrop {
  grid: ForecastGrid
  period: string
  records: { day: number; hour: number; pa: number[] }[]
}

/** See scripts/weather-studio/forecast-normal.py. Only the smoothed ERA5
 * reference is interpolated. The NOAA pressure samples stay on their grid. */
export function pressureAnomalies(input: unknown, grid: ForecastGrid, start: number) {
  const crop = input as PressureCrop | undefined
  const missing = new Float32Array(grid.width * grid.height).fill(NaN)
  const unavailable = () => missing
  if (
    crop?.period !== '1990-2019' ||
    !crop.grid ||
    Object.entries(SOURCE).some(([key, value]) => crop.grid[key as keyof ForecastGrid] !== value) ||
    !Array.isArray(crop.records) ||
    crop.records.length !== 13
  )
    return unavailable

  const normals: Float32Array[] = []
  for (const record of crop.records) {
    const time = start + normals.length * STEP
    const date = new Date(time)
    // WeatherBench indexes ordinal UTC days, so 20 November in 2024 is
    // day 325. Converting to a generic 365-day calendar shifts the reference.
    const day = 1 + Math.floor((time - Date.UTC(date.getUTCFullYear(), 0, 1)) / 86_400_000)
    if (
      record?.day !== day ||
      record.hour !== date.getUTCHours() ||
      !Array.isArray(record.pa) ||
      record.pa.length !== SOURCE.width * SOURCE.height ||
      record.pa.some((pa) => !Number.isFinite(pa) || pa < 90_000 || pa > 110_000)
    )
      return unavailable
    const hPa = Float32Array.from(record.pa, (pa) => pa / 100)
    const normal = new Float32Array(missing.length)
    for (let i = 0; i < normal.length; i++) {
      const lng = grid.west + ((i % grid.width) * (grid.east - grid.west)) / (grid.width - 1)
      const lat = grid.north - (Math.floor(i / grid.width) * (grid.north - grid.south)) / (grid.height - 1)
      normal[i] = sampleField(SOURCE, hPa, lng, lat)
    }
    normals.push(normal)
  }
  return (time: number, pressure: Float32Array) => {
    const sample = (time - start) / STEP
    const before = normals[Math.floor(sample)]
    const after = normals[Math.ceil(sample)]
    if (!before || !after) return missing
    const fraction = sample - Math.floor(sample)
    return pressure.map((value, i) => value - (before[i] * (1 - fraction) + after[i] * fraction))
  }
}
