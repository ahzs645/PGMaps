import { stormInk } from './ink'
import { reading, validTime, windFrom } from '../inspector/measurements'
import type { RadarVolume } from '../radar-volume/types'
import { sampleUpperWind, upperWindRange } from '../radar-volume/upperWind'
import { cloudHeightColor } from '../satellite/types'
import { humidityCode, modelName } from './humidity'
import { terrainDatum, terrainMetres } from './profile'
import { geoPosition, type Projection } from './projection'
import { pairedTop, sliceReading } from './section'
import { HUMIDITY_PALETTE, PALETTE } from './transfer'
import type { StormCamera } from './types'
import { dbz, isEstimated, levelKm, radarCode } from './volume'

type Context = CanvasRenderingContext2D
const plans = new WeakMap<RadarVolume, { threshold: number; clouds: boolean; canvas: HTMLCanvasElement }>()

/** Approximate terrain clearance at the horizontal eye position. */
export function flightTerrain(volume: RadarVolume, x: number, y: number, altitude: number) {
  const terrain = terrainMetres(volume, x, y)
  if (terrain == null || !Number.isFinite(terrain)) return null
  const km = altitude + (terrainDatum(volume) - terrain) / 1000
  if (!Number.isFinite(km)) return null
  if (volume.atmosphere)
    return (km < 0 ? 'Below model terrain' : '~' + km.toFixed(1) + ' km above model terrain') + ' · Not for navigation'
  return (km < 0 ? 'Below terrain' : '~' + km.toFixed(1) + ' km AGL') + ' · Not for navigation'
}

function windReading(u: number, v: number, showDirection: boolean) {
  if (!Number.isFinite(u) || !Number.isFinite(v)) return 'No data'
  if (!u && !v) return 'Calm'
  const direction = showDirection ? ' from ' + (Math.round(windFrom(u, v)) % 360) + '°' : ''
  return reading('wind', Math.hypot(u, v) * 3.6, 'metric') + direction
}

/** Model geopotential height approximates altitude above sea level. A Level
 * II radar needs a known antenna elevation to use the same reference. */
export function flightUpperWind(volume: RadarVolume, x: number, y: number, z: number, detailed = true) {
  const field = volume.upperWind
  const offset = volume.satellite || volume.datum === 'asl' ? 0 : volume.antennaMetres
  if (offset == null || !field || !(x >= 0 && x < 1 && y >= 0 && y < 1)) return null
  const [longitude, lat] = geoPosition(volume, x, y)
  // The normalized longitude at +180° is −180°, while the grid's eastern
  // edge remains +180°. Stay on the native world copy for interpolation.
  const lng = longitude + 360 * Math.round(((field.grid.west + field.grid.east) / 2 - longitude) / 360)
  const km = levelKm(volume, z) + offset / 1000
  const title = modelName(field.provider) + ' wind'
  const sample = sampleUpperWind(field, lng, lat, km * 1000)
  if (!sample) {
    const range = upperWindRange(field, lng, lat)
    if (range && (km * 1000 < range.bottom || km * 1000 > range.top))
      return title + ' · Outside ' + (range.bottom / 1000).toFixed(1) + '–' + (range.top / 1000).toFixed(1) + ' km ASL'
    return title + ' · No data'
  }
  const pressure = sample.lower === sample.upper ? sample.lower : sample.lower + '–' + sample.upper
  const height = detailed ? ' ~' + km.toFixed(1) + ' km ASL' : ''
  return title + height + ' · ' + pressure + ' hPa · ' + windReading(sample.u, sample.v, detailed)
}

/** Sample the native cell under the eye, independent of display cuts and
 * opacity. GOES gives a column top, radar a voxel and forecasts discrete
 * pressure levels with approximate heights. */
export function flightSample(
  volume: RadarVolume,
  x: number,
  y: number,
  z: number,
  showDirection = true,
  showTops = true,
) {
  if (!(x >= 0 && x < 1 && y >= 0 && y < 1)) return null
  const { width, height, depth, satellite } = volume
  const col = Math.floor(x * width)
  const row = Math.floor(y * height)
  const column = col + width * row
  if (satellite) {
    const top = satellite.heights[column]
    return top >= volume.bottomKm && top <= volume.topKm ? 'Cloud top · ' + top.toFixed(2) + ' km ASL' : null
  }
  if (isEstimated(volume)) {
    const levels = volume.estimate.flightWinds
    if (!levels.length) return 'Upper wind · No data'
    const km = levelKm(volume, z)
    const low = levels[0]
    const high = levels[levels.length - 1]
    if (!(km >= low.km && km <= high.km)) {
      if (levels.length === 1) return 'Wind only at ' + low.level + ' hPa (~' + low.km.toFixed(1) + ' km ISA)'
      return 'Wind · Outside ~' + low.km.toFixed(1) + '–' + high.km.toFixed(1) + ' km ISA'
    }
    // Select by height before checking the cell. Replacing a missing or
    // below-ground sample with a higher wind would conceal the gap.
    const nearest = levels.reduce((a, b) => (Math.abs(km - b.km) < Math.abs(km - a.km) ? b : a))
    // The model starts in the north. Its reconstruction starts in the south.
    const index = col + width * (height - 1 - row)
    const label =
      (showDirection ? 'Wind · nearest ' : 'Nearest ') +
      nearest.level +
      ' hPa (~' +
      nearest.km.toFixed(1) +
      ' km ISA) · '
    return label + windReading(nearest.u[index], nearest.v[index], showDirection)
  }
  if (!(z >= 0 && z < 1)) return null
  const index = column + width * height * Math.floor(z * depth)
  if (volume.atmosphere || volume.sourceLevelsKm) return sliceReading(volume, index)
  const value = dbz(volume.data[index])
  const radar = value == null ? 'No data' : value + ' dBZ'
  if (!volume.companion || !showTops) return 'Radar here · ' + radar
  const top = pairedTop(volume, column)
  return (
    (showDirection ? 'Radar · ' : '') +
    radar +
    ' · ' +
    volume.companion.site +
    ' top ' +
    (top == null ? 'unavailable' : top.toFixed(2) + ' km ASL')
  )
}

/** Spoken only on request so that moving or playing a replay stays quiet. */
export function flightAnnouncement(volume: RadarVolume, camera: StormCamera, showTops = true) {
  if (!camera.flight || (camera.flightMix ?? 1) <= 0.98) return null
  const [x, y, z] = camera.flight
  const [lng, lat] = geoPosition(volume, x, y)
  const estimated = isEstimated(volume)
  const altitude = levelKm(volume, z)
  const datum =
    volume.satellite || volume.datum === 'asl'
      ? altitude < 0
        ? ' below sea level'
        : ' above sea level'
      : estimated
        ? ''
        : ' above radar'
  const sample =
    flightSample(volume, x, y, z, true, showTops) ?? (volume.satellite ? 'No cloud top here' : 'Outside data coverage')
  const aloft = flightUpperWind(volume, x, y, z)
  return [
    'Flight at ' + Math.abs(altitude).toFixed(1) + ' km' + datum,
    'Heading ' + (Math.round(camera.yaw + 360) % 360) + ' degrees',
    'Latitude ' + lat.toFixed(3) + ', longitude ' + lng.toFixed(3),
    flightTerrain(volume, x, y, altitude)?.replace('~', 'About '),
    sample.replace('~', 'about ').replace('ISA', 'in the standard atmosphere'),
    estimated ? volume.estimate.wind.provider : volume.site,
    validTime(Date.parse(volume.time)),
    showTops && volume.companion && volume.companion.site + ' scan ' + validTime(Date.parse(volume.companion.time)),
    aloft?.replace('~', 'at about '),
    volume.upperWind === null && 'GFS wind profile unavailable',
    aloft && volume.upperWind && volume.upperWind.provider + ', valid ' + validTime(volume.upperWind.time),
  ]
    .filter(Boolean)
    .join('. ')
}

/** North-up plan of the full domain, independent of the current cutaway. */
function overhead(volume: RadarVolume, threshold: number, clouds: boolean) {
  const current = plans.get(volume)
  if (current?.threshold === threshold && current.clouds === clouds) return current.canvas
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  const { width, height, depth, satellite } = volume
  canvas.width = width
  canvas.height = height
  const bitmap = ctx.createImageData(width, height)
  const cut = volume.atmosphere ? humidityCode(threshold) : radarCode(threshold)
  const palette = volume.atmosphere ? HUMIDITY_PALETTE : PALETTE
  const cover = clouds && isEstimated(volume) ? volume.estimate.cloud : null
  for (let i = 0; i < width * height; i++) {
    const dest = 4 * ((height - 1 - Math.floor(i / width)) * width + (i % width))
    if (satellite) {
      if (satellite.heights[i] >= threshold) bitmap.data.set([...cloudHeightColor(satellite.heights[i]), 255], dest)
      continue
    }
    let peak = 0
    let cloud = 0
    for (let z = 0; z < depth; z++) {
      const index = i + width * height * z
      peak = Math.max(peak, volume.data[index])
      if (cover) cloud = Math.max(cloud, cover[index])
    }
    if (peak >= cut) bitmap.data.set(palette.subarray(4 * peak, 4 * peak + 4), dest)
    else if (cloud) bitmap.data.set([186, 209, 233, Math.round(cloud * 0.6)], dest)
  }
  ctx.putImageData(bitmap, 0, 0)
  plans.set(volume, { canvas, threshold, clouds })
  return canvas
}

/** Draw the locator and return the right edge available for flight labels. */
export function flightMap(
  ctx: Context,
  p: Projection,
  volume: RadarVolume,
  threshold: number,
  clouds: boolean,
  creditSpace = 0,
  ink = stormInk(false),
) {
  if (p.width < 320 || p.height < 420 || (p.width < 600 && p.height < 540)) return p.width - 66
  const side = p.width < 600 ? 80 : 108
  const scale = side / Math.max(p.size[0], p.size[1])
  const width = p.size[0] * scale
  const height = p.size[1] * scale
  const x = p.width - width - (p.height < 540 ? 66 : 20)
  const y = p.height - height - 34 - creditSpace
  ctx.save()
  ctx.translate(x, y)
  ctx.fillStyle = ink.plate
  ctx.strokeStyle = ink.axis
  ctx.lineWidth = 1
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(overhead(volume, threshold, clouds), 0, 0, width, height)
  ctx.strokeRect(0, 0, width, height)
  ctx.font = '600 10px system-ui'
  ctx.textAlign = 'center'
  ctx.fillStyle = ink.strong
  ctx.strokeStyle = ink.halo
  ctx.lineWidth = 3
  ctx.strokeText('N', width / 2, -10)
  ctx.fillText('N', width / 2, -10)
  ctx.translate(p.eye[0] * scale, height - p.eye[1] * scale)
  ctx.rotate(Math.atan2(p.forward[0], p.forward[1]))
  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#12364c'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(0, -10)
  ctx.lineTo(6, 7)
  ctx.lineTo(0, 4)
  ctx.lineTo(-6, 7)
  ctx.closePath()
  ctx.stroke()
  ctx.fill()
  ctx.restore()
  return x - 12
}
