import type { SatelliteGrid } from '../imagery/satelliteGrid'
import type { PairedTops, RadarVolume } from './types'

/** Only the bundled Tampa case has matching archived winds. */
export function pairedScan(scan: RadarVolume, grid: SatelliteGrid, antennaMetres: number): RadarVolume {
  if (grid.site !== 'GOES-16' || scan.site !== 'KTBW')
    throw new Error('The Tampa radar and GOES readings do not match this acquisition window.')
  return { ...pairTops(scan, grid, antennaMetres), surfaceFlow: grid.surfaceFlow, upperWind: grid.upperWind }
}

/**
 * Match the first reflectivity radial, not the end of the radar sweep or
 * the start time rounded to ten minutes. Keep the native top heights (including
 * their missing samples) instead of inventing intermediate structure between
 * the much coarser GOES cells. Both grids run from southwest to northeast.
 */
export function pairTops(scan: RadarVolume, grid: SatelliteGrid, antennaMetres: number): RadarVolume {
  const when = Date.parse(scan.time)
  const start = Date.parse(grid.startTime)
  const end = Date.parse(grid.endTime)
  if (!(when >= start && when <= end && end > start && end - start <= 600_000) || !Number.isFinite(antennaMetres))
    throw new Error('The first radar radial falls outside the GOES acquisition window.')
  const { site, sourceUrl, time, startTime, endTime } = grid
  const { width, height } = scan
  const [w, s, e, n] = scan.bounds
  const [west, south, east, north] = grid.bounds
  if (
    !(west <= w && west < east && e <= east && south <= s && south < north && n <= north) ||
    !Number.isInteger(grid.width) ||
    !Number.isInteger(grid.height) ||
    grid.width < 1 ||
    grid.height < 1 ||
    grid.heights.length !== grid.width * grid.height
  )
    throw new Error('The cloud-top grid does not cover this radar area.')
  const heights = new Float32Array(width * height).fill(NaN)
  for (let y = 0; y < height; y++) {
    const latitude = s + (n - s) * ((y + 0.5) / height)
    const row = Math.floor(((latitude - south) / (north - south)) * grid.height)
    for (let x = 0; x < width; x++) {
      const longitude = w + (e - w) * ((x + 0.5) / width)
      const column = Math.floor(((longitude - west) / (east - west)) * grid.width)
      heights[x + y * width] = grid.heights[column + row * grid.width] / 1000
    }
  }
  const base = antennaMetres / 1000
  if (!heights.some((height) => height >= base + scan.bottomKm && height < base + scan.topKm))
    throw new Error('No good-quality cloud tops within this radar volume. Try another scan.')
  const companion: PairedTops = { site, sourceUrl, time, startTime, endTime, heights }
  return { ...scan, antennaMetres, companion }
}
