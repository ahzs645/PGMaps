import type { ForecastFrame } from '../forecast/types'
import type { RadarVolume } from '../radar-volume/types'
import { decodeHumidity, humidityCode } from './humidity'
import { geoPosition, sectionPlane } from './projection'
import { HEIGHT_PALETTE, humidityColour, pairedSurface, PALETTE } from './transfer'
import { type StormSettings } from './types'
import { cellCenter, dbz, isEstimated, radarCode, voxelHeightKm } from './volume'

function northIndex(volume: RadarVolume, column: number) {
  return (column % volume.width) + (volume.height - 1 - Math.floor(column / volume.width)) * volume.width
}

export function heightLabel(volume: RadarVolume, index: number) {
  const km = voxelHeightKm(volume, index)
  const precision = volume.sourceLevelsKm && !Number.isInteger(km * 10) ? 2 : 1
  return km.toFixed(precision) + (volume.datum === 'asl' || volume.satellite ? ' km ASL' : ' km')
}

/** A paired retrieval remains in its own datum, even when drawn on the radar axis. */
export function pairedTop(volume: RadarVolume, column: number) {
  const top = volume.companion?.heights[column]
  return top != null && Number.isFinite(top) && top >= 0 ? top : null
}

export function sliceReading(volume: RadarVolume, index: number) {
  const code = volume.data[index]
  const rh = volume.atmosphere && decodeHumidity(code)
  const amount = volume.atmosphere
    ? rh == null
      ? 'No RH data'
      : rh + '% RH'
    : code < 2
      ? volume.sourceLevelsKm && code === 0
        ? 'No coverage'
        : 'No data'
      : dbz(code) + ' dBZ'
  return amount + ' · ' + heightLabel(volume, index)
}

/** Both the plotted pixels and the pointer use a top-left origin. */
export function sectionGrid(volume: RadarVolume, settings: StormSettings) {
  const { axis, index } = sectionPlane(volume, settings)
  const width = axis === 0 ? volume.height : volume.width
  const height = axis === 2 ? volume.height : volume.depth
  function voxel(col: number, row: number) {
    const x = axis === 0 ? index : col
    const y = axis === 1 ? index : axis === 0 ? col : height - row - 1
    const z = axis === 2 ? index : height - row - 1
    return x + volume.width * (y + volume.height * z)
  }
  return { width, height, voxel }
}

/** One unresampled slice. */
export function sectionImage(volume: RadarVolume, settings: StormSettings) {
  const { width, height, voxel } = sectionGrid(volume, settings)
  const cut = radarCode(settings.threshold)
  const plane = volume.width * volume.height
  const paired = settings.cloudTops && settings.section !== 'level' ? pairedSurface(volume) : null
  const clouds = settings.style === 'cloud' && isEstimated(volume) ? volume.estimate.cloud : null
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const i = voxel(col, row)
      const offset = (col + width * row) * 4
      const column = i % plane
      if (volume.satellite) {
        const km = volume.satellite.heights[column]
        if (km >= settings.minimumTopKm && volume.satellite.cloud[i] >= 128) {
          const start = 4 * Math.round((km / 20) * 255)
          rgba.set(HEIGHT_PALETTE.subarray(start, start + 4), offset)
        }
        continue
      }
      const code = volume.data[i]
      if (volume.atmosphere) {
        const terrain = volume.atmosphere.terrain[northIndex(volume, column)]
        const rh = decodeHumidity(code)
        if (voxelHeightKm(volume, i) * 1000 <= terrain) rgba.set([59, 105, 88, 255], offset)
        else if (rh != null && rh >= settings.humidityThreshold) rgba.set([...humidityColour(rh), 255], offset)
        continue
      }
      if (paired && paired[i] >= 128) {
        rgba.set([247, 251, 255, 255], offset)
        continue
      }
      // Keep qualifying echoes opaque. The dBZ threshold only filters echoes,
      // so a dry, overcast column remains visible in the cloud view.
      if (code >= cut) rgba.set(PALETTE.subarray(code * 4, code * 4 + 4), offset)
      else if (clouds?.[i]) rgba.set([186, 199, 212, clouds[i]], offset)
    }
  }
  return { width, height, rgba }
}

/** The source layers are in percent. The volume's tapered opacity at a
 * particular height cannot be used to recover these model values. */
function cloudCover(frame: ForecastFrame, index: number) {
  const { low, mid, high } = frame.cloudLayers
  const layers = [low[index], mid[index], high[index]]
  const percent = (value: number) => (Number.isFinite(value) ? Math.round(value * 10) / 10 + '%' : 'unavailable')
  if (!layers.some(Number.isFinite)) {
    const total = frame.fields.cloud[index]
    return Number.isFinite(total)
      ? 'Total cover ' + percent(total) + ' · No layer breakdown'
      : 'Cloud cover unavailable'
  }
  return 'Low ' + percent(layers[0]) + ' · Mid ' + percent(layers[1]) + ' · High ' + percent(layers[2])
}

/** Summarize the full column, including levels hidden by a horizontal cut.
 * A missing level never establishes an echo top. GOES has no vertical profile. */
export function columnReading(
  volume: RadarVolume,
  index: number,
  settings: StormSettings,
): {
  location: string
  lines: string[]
  cover?: string
  peakIndex?: number
} {
  const plane = volume.width * volume.height
  const column = index % plane
  const [x, y] = cellCenter(volume, column)
  const [lng, lat] = geoPosition(volume, x, y)
  const location = lat.toFixed(3) + '°, ' + lng.toFixed(3) + '°'
  if (volume.satellite) {
    const km = volume.satellite.heights[column]
    const lines = [Number.isFinite(km) ? 'Top · ' + km.toFixed(2) + ' km ASL' : 'No valid cloud top']
    if (km < settings.minimumTopKm) lines.push('Below the minimum height')
    return { location, lines }
  }
  const estimated = isEstimated(volume)
  // The reconstructed volume starts in the south. Forecast rows start in the north.
  const frame = estimated ? volume.estimate.frame : null
  const source = northIndex(volume, column)
  const cover = frame && settings.style === 'cloud' ? cloudCover(frame, source) : undefined
  const humidity = !!volume.atmosphere
  const cut = humidity ? humidityCode(settings.humidityThreshold) : radarCode(settings.threshold)
  const paired = settings.cloudTops && volume.companion
  const retrieved = pairedTop(volume, column)
  const extra = paired
    ? [paired.site + (retrieved == null ? ' · No retrieval' : ' top · ' + retrieved.toFixed(2) + ' km ASL')]
    : []
  let peak = 1,
    peakLevel = -1,
    top = -1
  for (let z = 0; z < volume.depth; z++) {
    const code = volume.data[column + plane * z]
    if (code > peak) {
      peak = code
      peakLevel = z
    }
    if (code >= cut) top = z
  }
  if (peakLevel < 0) {
    if (humidity) return { location, lines: ['No humidity profile'] }
    if (!frame) return { location, lines: ['No valid radar returns', ...extra] }
    const amount = frame.fields.precipitation[source]
    const available = frame.accumulationHours > 0 && Number.isFinite(amount) && amount >= 0
    return { location, cover, lines: [available ? 'No estimated echo' : 'Precipitation unavailable'] }
  }
  const height = (z: number) => heightLabel(volume, column + plane * z)
  const limit = top === volume.depth - 1 ? ' (grid limit)' : ''
  if (humidity) {
    const lines = [
      'Column peak ' + decodeHumidity(peak) + '% RH · ' + height(peakLevel),
      top < 0
        ? 'Below ' + settings.humidityThreshold + '% RH'
        : 'Highest ≥' + settings.humidityThreshold + '% RH · ' + height(top) + limit,
    ]
    return { location, lines, peakIndex: column + plane * peakLevel }
  }
  const lines = [
    (estimated ? 'Est. column peak ' : 'Column peak ') + dbz(peak) + ' dBZ · ' + height(peakLevel),
    top < 0 ? 'Below ' + settings.threshold + ' dBZ' : '≥' + settings.threshold + ' dBZ top · ' + height(top) + limit,
    ...extra,
  ]
  return { location, lines, cover, peakIndex: column + plane * peakLevel }
}

export function sectionCaption(volume: RadarVolume, settings: StormSettings) {
  const { axis, index, fraction } = sectionPlane(volume, settings)
  if (axis === 2) return heightLabel(volume, index * volume.width * volume.height)
  const value = geoPosition(volume, fraction, fraction)[axis]
  const side = axis === 0 ? (value < 0 ? 'W' : 'E') : value < 0 ? 'S' : 'N'
  return Math.abs(value).toFixed(2) + '° ' + side
}
