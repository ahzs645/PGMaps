import { radarColumn, RANGE_FOLDED } from './velocity'
import { RADAR_OFFSET, RADAR_SCALE, type RadarCore, type RadarVolume } from './types'

/** One reflectivity code per column, still south to north. All-missing columns stay zero. */
export function columnMaximum({ width, height, depth, data }: RadarVolume): Uint8Array {
  const plane = width * height
  const maxima = new Uint8Array(plane)
  for (let z = 0; z < depth; z++) {
    for (let xy = 0; xy < plane; xy++) {
      const value = data[z * plane + xy]
      if (value > 1 && value > maxima[xy]) maxima[xy] = value
    }
  }
  return maxima
}

// Display heuristics, not official storm cell identification or a forecast.
export const CORE_DBZ = 55
export const CORE_KM2 = 25
export const MAX_MINUTES = 12
export const MAX_KMH = 120
const MIN_CODE = CORE_DBZ * RADAR_SCALE + RADAR_OFFSET
const KM_PER_DEGREE = (6371 * Math.PI) / 180

/** Group edge-connected high-return columns, excluding isolated pixels. */
export function findCores(volume: RadarVolume): RadarCore[] {
  const {
    width,
    height,
    bounds: [west, south, east, north],
  } = volume
  const dx = (east - west) / width
  const dy = (north - south) / height
  const maxima = columnMaximum(volume)
  const queue: number[] = []
  const cores: RadarCore[] = []
  for (let seed = 0; seed < maxima.length; seed++) {
    if (maxima[seed] < MIN_CODE) continue
    queue.push(seed)
    let x = 0
    let y = 0
    let peak = 0
    let count = 0
    while (queue.length) {
      const i = queue.pop()!
      if (maxima[i] < MIN_CODE) continue
      const col = i % width
      x += col + 0.5
      y += Math.floor(i / width) + 0.5
      count++
      peak = Math.max(peak, maxima[i])
      maxima[i] = 0
      if (col && maxima[i - 1] >= MIN_CODE) queue.push(i - 1)
      if (col + 1 < width && maxima[i + 1] >= MIN_CODE) queue.push(i + 1)
      if (maxima[i - width] >= MIN_CODE) queue.push(i - width)
      if (maxima[i + width] >= MIN_CODE) queue.push(i + width)
    }
    const latitude = south + (dy * y) / count
    const longitude = west + (dx * x) / count
    const areaKm2 = count * dx * dy * KM_PER_DEGREE ** 2 * Math.cos((latitude * Math.PI) / 180)
    if (areaKm2 >= CORE_KM2) {
      cores.push({
        longitude,
        latitude,
        areaKm2,
        peak: (peak - RADAR_OFFSET) / RADAR_SCALE,
        trail: [[longitude, latitude]],
      })
    }
  }
  return cores
}

function distance(a: RadarCore, b: RadarCore) {
  const cos = Math.cos((((a.latitude + b.latitude) / 2) * Math.PI) / 180)
  return KM_PER_DEGREE * Math.hypot((a.longitude - b.longitude) * cos, a.latitude - b.latitude)
}

/** Only join plausible matches in consecutive observations, nearest pair first. */
export function withTrails(volumes: RadarVolume[]): RadarVolume[] {
  let previous: RadarCore[] = []
  return volumes.map((volume, index) => {
    const cores = findCores(volume)
    const last = volumes[index - 1]
    const minutes = last && (Date.parse(volume.time) - Date.parse(last.time)) / 60_000
    if (last?.site === volume.site && minutes > 0 && minutes <= MAX_MINUTES) {
      const pairs = []
      for (const from of previous) {
        for (const to of cores) {
          const km = distance(from, to)
          if (km <= (MAX_KMH * minutes) / 60) pairs.push({ from, to, km })
        }
      }
      const matched = new Set<RadarCore>()
      for (const { from, to } of pairs.sort((a, b) => a.km - b.km)) {
        if (matched.has(from) || matched.has(to)) continue
        to.trail = [...from.trail, ...to.trail]
        matched.add(from)
        matched.add(to)
      }
    }
    previous = cores
    return { ...volume, cores }
  })
}

/** Read the same column the overhead map colours, without a new allocation. */
export function sampleRadarColumn(volume: RadarVolume, longitude: number, latitude: number, velocity = false): number {
  const index = radarColumn(volume, longitude, latitude)
  if (index < 0) return NaN
  if (velocity) {
    const code = volume.velocity?.data[index]
    return code !== undefined && code > RANGE_FOLDED ? code / 100 : NaN
  }
  const { width, height, depth, data } = volume
  let peak = 0
  for (let z = 0; z < depth; z++) peak = Math.max(peak, data[index + width * height * z])
  return peak >= 2 ? (peak - RADAR_OFFSET) / RADAR_SCALE : NaN
}
