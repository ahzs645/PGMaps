import { fieldLegend } from '../fields/scales'
import type { RadarVolume } from '../radar-volume/types'
import { CLOUD_HEIGHT_STOPS } from '../satellite/types'
import { flightMap, flightSample, flightTerrain, flightUpperWind } from './flightOverlay'
import { terrainFraction } from './profile'
import { clipping, geoFraction, geoPosition, inFront, project, sectionPlane, type Projection } from './projection'
import { columnReading, sectionCaption, sliceReading } from './section'
import { REFLECTIVITY_STOPS } from './transfer'
import { stormInk, type StormInk } from './ink'
import { clamp, type StormSettings, type Vec3 } from './types'
import { cellCenter, isEstimated, levelKm, stormWind, verticalScale, voxelHeightKm } from './volume'
import { aboveWindCut, sampleWind, windFraction, windLegend, windSpeedLabel, windTime, windVector } from './wind'

type Context = CanvasRenderingContext2D

/** Set by `annotate` for the picture it is drawing, on screen or into an export. */
let ink: StormInk = stormInk(false)
type Pixel = { x: number; y: number }
export type Place = { name: string; longitude: number; latitude: number }
// Keep in step with the storm footer reserved by presentation/captions.ts.
const FLIGHT_STACK_WIDTH = 600
const HUMIDITY_STOPS = fieldLegend('humidity')!.stops.map(({ value, color }) => [value, color] as const)

function overFlightReadout(p: Projection, point: Pixel) {
  const compact = p.width <= FLIGHT_STACK_WIDTH
  return p.flightMix > 0.98 && point.y > p.height - (compact ? 198 : 144) && (compact || point.x < 540)
}

function line(ctx: Context, a: Pixel, b: Pixel, color: string, width = 1) {
  ctx.beginPath()
  ctx.moveTo(a.x, a.y)
  ctx.lineTo(b.x, b.y)
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke()
}

function text(
  ctx: Context,
  value: string,
  x: number,
  y: number,
  align: CanvasTextAlign = 'center',
  color = ink.text,
  font = '500 11px system-ui',
  maxWidth = 10000,
) {
  ctx.font = font
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  ctx.strokeStyle = ink.halo
  ctx.lineWidth = 3
  ctx.lineJoin = 'round'
  ctx.strokeText(value, x, y, maxWidth)
  ctx.fillStyle = color
  ctx.fillText(value, x, y, maxWidth)
}
/** Project the physical height ruler on the leftmost edge at the current bearing. */
function axes(ctx: Context, p: Projection, volume: RadarVolume, legendTop: number) {
  const corners = [
    [0, 0],
    [0, 1],
    [1, 1],
    [1, 0],
  ]
  const [x, y] = corners.reduce((a, b) => (project(p, a[0], a[1], 0).x < project(p, b[0], b[1], 0).x ? a : b))
  const base = project(p, x, y, 0)
  const tip = project(p, x, y, 1)
  if (base.y - tip.y > 54) {
    line(ctx, base, tip, ink.axis)
    const labelOffset = Math.min(base.x, tip.x) > 45 ? -1 : 1
    const spacing = base.y - tip.y < 92 ? 10 : 5
    for (let km = Math.ceil(volume.bottomKm / spacing) * spacing; km <= volume.topKm; km += spacing) {
      const z = (km - volume.bottomKm) / (volume.topKm - volume.bottomKm)
      const tick = project(p, x, y, z)
      if (tick.y > legendTop || tick.y < 8) continue
      line(ctx, tick, { x: tick.x + 5 * labelOffset, y: tick.y }, ink.axis)
      text(ctx, km + ' km', tick.x + 9 * labelOffset, tick.y, labelOffset < 0 ? 'right' : 'left')
    }
  }
  const directions = ['W', 'N', 'E', 'S']
  const occupied: Pixel[] = []
  for (let i = 0; i < 4; i++) {
    const [x0, y0] = corners[i]
    const [x1, y1] = corners[(i + 1) % 4]
    const mark = project(p, 0.5 + (x0 + x1 - 1) * 0.54, 0.5 + (y0 + y1 - 1) * 0.54, 0)
    line(ctx, project(p, x0, y0, 0), project(p, x1, y1, 0), ink.edge)
    if (mark.x > 8 && mark.x < p.width - 8 && mark.y > 8 && mark.y < legendTop && (i === 1 || p.width > 520)) {
      text(ctx, directions[i], mark.x, mark.y, 'center', i === 1 ? ink.accent : ink.soft, '700 11px system-ui')
      occupied.push(mark)
    }
  }
  return occupied
}

function section(ctx: Context, p: Projection, volume: RadarVolume, settings: StormSettings) {
  const { axis, fraction } = sectionPlane(volume, settings)
  const vertices = [
    [0, 0],
    [0, 1],
    [1, 1],
    [1, 0],
  ].map(([x, y]) => {
    const values = [x, y]
    values.splice(axis, 0, fraction)
    return project(p, ...(values as Vec3))
  })
  if (vertices.some((point) => !inFront(p, point))) return
  ctx.save()
  ctx.setLineDash([5, 4])
  vertices.forEach((a, i) => line(ctx, a, vertices[(i + 1) % 4], ink.accent, 1.3))
  ctx.restore()
  const anchor = vertices.reduce((a, b) => (a.y < b.y ? a : b))
  text(ctx, sectionCaption(volume, settings), anchor.x, anchor.y - 10, 'center', ink.accent)
}

function coreTrails(ctx: Context, p: Projection, volume: RadarVolume, threshold: number) {
  const markers: Pixel[] = []
  const ground = (lng: number, lat: number) => {
    const [x, y] = geoFraction(volume, lng, lat)
    return project(p, x, y, terrainFraction(volume, x, y) ?? 0)
  }
  for (const core of volume.cores ?? []) {
    if (core.peak < threshold) continue
    const trace = core.trail.map(([lng, lat]) => ground(lng, lat))
    const center = ground(core.longitude, core.latitude)
    for (let i = 1; i < trace.length; i++) {
      if (!inFront(p, trace[i - 1]) || !inFront(p, trace[i])) continue
      line(ctx, trace[i - 1], trace[i], ink.halo, 4)
      line(ctx, trace[i - 1], trace[i], ink.amber, 2)
    }
    if (!inFront(p, center)) continue
    ctx.beginPath()
    ctx.arc(center.x, center.y, 5, 0, 2 * Math.PI)
    ctx.strokeStyle = ink.halo
    ctx.fillStyle = ink.amber
    ctx.lineWidth = 2
    ctx.fill()
    ctx.stroke()
    if (
      !overFlightReadout(p, center) &&
      !markers.some((m) => Math.abs(m.x - center.x) < 60 && Math.abs(m.y - center.y) < 30)
    ) {
      text(ctx, core.peak + ' dBZ', center.x, center.y - 14, 'center', ink.amber, '700 11px system-ui')
      markers.push(center)
    }
  }
  return markers
}

function towns(
  ctx: Context,
  p: Projection,
  volume: RadarVolume,
  places: Place[],
  occupied: Pixel[],
  directions: Pixel[],
) {
  const drawn: Pixel[] = []
  const mobile = p.width < 540
  const font = mobile ? '600 11px system-ui' : '600 12px system-ui'
  ctx.font = font
  const candidates: Place[] = volume.radar ? [{ ...volume.radar, name: volume.site }, ...places] : places
  for (const place of candidates) {
    const [x, y] = geoFraction(volume, place.longitude, place.latitude)
    if (x < 0 || y < 0 || x > 1 || y > 1) continue
    const point = project(p, x, y, terrainFraction(volume, x, y) ?? 0)
    if (!inFront(p, point) || point.x < 40 || point.x > p.width - 40 || point.y < 72 || point.y > p.height - 60)
      continue
    if (overFlightReadout(p, point)) continue
    if (drawn.some((a) => Math.abs(point.x - a.x) < 100 && Math.abs(point.y - a.y) < 36)) continue
    if (occupied.some((a) => Math.abs(point.x - a.x) < 82 && Math.abs(point.y - a.y) < 36)) continue
    if (directions.some((a) => Math.abs(point.x - a.x) < 10 && Math.abs(point.y - a.y) < 10)) continue
    const half = ctx.measureText(place.name).width / 2
    const above = !directions.some((a) => Math.abs(point.x - a.x) < half + 10 && Math.abs(point.y - 11 - a.y) < 14)
    drawn.push(point)
    const accent = place.name === volume.site ? ink.accent : ink.strong
    ctx.beginPath()
    ctx.arc(point.x, point.y, 2.8, 0, 2 * Math.PI)
    ctx.fillStyle = ink.halo
    ctx.fill()
    ctx.strokeStyle = accent
    ctx.lineWidth = 1.5
    ctx.stroke()
    text(ctx, place.name, point.x, point.y + (above ? -11 : 13), 'center', accent, font)
    if (drawn.length >= (mobile ? 3 : 6)) break
  }
  return drawn
}

const creditFont = '400 10px system-ui'

/** Keep long radar credits legible and separate from the numeric scale, including in captures. */
function creditLayout(ctx: Context, width: number, attribution: string) {
  ctx.font = creditFont
  const span = attribution ? ctx.measureText(attribution).width : 0
  const limit = (width - 26) * 1.12
  const rows: string[] = []
  if (span > limit) {
    let row = ''
    for (const word of attribution.split(' ')) {
      const next = row ? row + ' ' + word : word
      if (row && ctx.measureText(next).width > limit) {
        rows.push(row)
        row = word
      } else row = next
    }
    rows.push(row)
  } else if (attribution) rows.push(attribution)
  const extra = Math.max(0, rows.length - 1) * 12
  return { rows, extra, inset: extra + (width < 750 || span > width - 300 ? 28 : 14) }
}

function legend(
  ctx: Context,
  p: Projection,
  volume: RadarVolume,
  settings: StormSettings,
  gridKm: number,
  credits: ReturnType<typeof creditLayout>,
) {
  const height = p.height - credits.inset
  const flight = p.flightMix > 0.98
  const field = settings.wind && stormWind(volume)
  const upper = flight && volume.upperWind
  const source = field || upper
  const stacked = p.width <= (flight ? FLIGHT_STACK_WIDTH : 540)
  const margin = flight && !stacked ? (p.height < 540 ? 186 : 148) : p.height < (flight ? 600 : 420) ? 66 : 14
  // Leave room for the wind key and locator on narrow landscape views.
  const reserve = flight && source && !stacked ? margin + 228 : flight ? 146 : 44
  const width = Math.max(1, Math.min(248, p.width - reserve))
  const x = 22
  const satellite = !!volume.satellite
  const humidity = !!volume.atmosphere
  const paired = settings.cloudTops && volume.companion
  const colors =
    (satellite
      ? settings.satelliteStyle === 'height'
      : humidity
        ? settings.humidityStyle === 'humidity'
        : settings.style === 'reflectivity') || settings.section !== 'none'
  const scale = verticalScale(volume, settings.exaggeration)
  const style = settings.style === 'reflectivity' ? 'dBZ' : colors ? 'Clouds · section dBZ' : 'Cloud rendering'
  const estimate = isEstimated(volume) ? volume.estimate : null
  const period = estimate ? 'Est. ' + estimate.frame.accumulationHours + ' h' : volume.site
  const gaps = estimate?.missingRates
    ? estimate.missingRates === volume.width * volume.height
      ? ' · no rates'
      : ' · partial rates'
    : ''
  const threshold = satellite ? settings.minimumTopKm : humidity ? settings.humidityThreshold : settings.threshold
  const label = satellite
    ? volume.site + ' · Tops, km ASL'
    : humidity
      ? volume.site + ' · RH ≥ ' + threshold + '% · km ASL'
      : paired
        ? volume.site + (colors ? ' dBZ' : '') + ' + ' + paired.site + ' tops ' + paired.time.slice(11, 16) + 'Z'
        : period + ' · ' + style + gaps + (volume.datum === 'asl' ? ' · km ASL' : '')
  if (colors) {
    const start = threshold < 0 ? -10 : 0
    const fraction = (value: number) => (value - start) / ((satellite ? 20 : humidity ? 100 : 80) - start)
    const gradient = ctx.createLinearGradient(x, 0, x + width, 0)
    for (const [value, color] of satellite ? CLOUD_HEIGHT_STOPS : humidity ? HUMIDITY_STOPS : REFLECTIVITY_STOPS)
      if (value >= start) gradient.addColorStop(fraction(value), color)
    ctx.fillStyle = gradient
    ctx.fillRect(x, height - 19, width, 6)
    if (threshold > start) {
      const gap = fraction(threshold) * width
      ctx.fillStyle = ink.masked
      ctx.fillRect(x, height - 19, gap, 6)
      line(ctx, { x: x + gap, y: height - 21 }, { x: x + gap, y: height - 11 }, ink.strong, 1.5)
    }
    for (const tick of satellite ? [0, 5, 10, 15, 20] : humidity ? [0, 25, 50, 75, 100] : [start, 20, 40, 60, 80])
      text(ctx, String(tick), x + fraction(tick) * width, height - 3)
  }
  text(ctx, label, x, height - (colors ? 32 : 4), 'left', ink.strong, '600 12px system-ui', width + 12)
  const distance = (satellite || isEstimated(volume) ? '~' : '') + gridKm + ' km grid · '
  const detail = (settings.grid ? distance : '') + scale + '× height'
  text(ctx, detail, x, height - (colors ? 50 : 22), 'left', ink.soft)
  const simulations = [settings.rain ? 'rain' : '', settings.lightning ? 'lightning' : ''].filter(Boolean)
  if (simulations.length)
    text(ctx, 'Simulated ' + simulations.join(' and '), x, height - (colors ? 68 : 40), 'left', ink.amber)
  if (flight) {
    const right = flightMap(ctx, p, volume, threshold, settings.style === 'cloud', credits.extra, ink)
    const eyeX = p.eye[0] / p.size[0]
    const eyeY = p.eye[1] / p.size[1]
    const eyeZ = p.eye[2] / p.size[2]
    const altitude = levelKm(volume, eyeZ)
    const heading = Math.round((Math.atan2(p.forward[0], p.forward[1]) * 180) / Math.PI + 360) % 360
    const spacing = upper || credits.extra ? 15 : field && p.width <= FLIGHT_STACK_WIDTH ? 16 : 18
    const y = height - (colors ? 50 : 22) - spacing * (simulations.length ? 2 : 1)
    const datum = volume.satellite || volume.datum === 'asl' ? ' ASL' : isEstimated(volume) ? '' : ' above radar'
    const headingText = 'Flight · ' + String(heading).padStart(3, '0') + '° · ' + altitude.toFixed(1) + ' km' + datum
    const headingWidth = source && !stacked && !colors ? width + 6 : right - x
    text(
      ctx,
      headingText,
      x,
      y,
      'left',
      ink.accent,
      p.width < 360 ? '600 11px system-ui' : '600 12px system-ui',
      headingWidth,
    )
    const terrain = p.width > 600 && flightTerrain(volume, eyeX, eyeY, altitude)
    if (terrain) {
      const left = x + ctx.measureText(headingText).width + 14
      ctx.font = '500 11px system-ui'
      const terrainRight = source && !colors ? p.width - margin - 222 : right
      if (left + ctx.measureText(terrain).width <= terrainRight) text(ctx, terrain, left, y, 'left', ink.amber)
    }
    const [lng, lat] = geoPosition(volume, eyeX, eyeY)
    const location = lat.toFixed(3) + '°, ' + lng.toFixed(3) + '°'
    text(ctx, location, x, y - spacing, 'left')
    const compact = p.width < 540
    const left = compact ? x : x + ctx.measureText(location).width + 16
    const row = y - (compact ? 2 : 1) * spacing
    const sample = flightSample(volume, eyeX, eyeY, eyeZ, right - left >= 330, settings.cloudTops)
    if (sample) text(ctx, sample, left, row, 'left', ink.strong, '600 11px system-ui', right - left)
    if (upper) {
      const aloft = flightUpperWind(volume, eyeX, eyeY, eyeZ, right - x >= 330)
      if (aloft) text(ctx, aloft, x, row - spacing, 'left', ink.accent, '600 11px system-ui', right - x)
    }
  }
  if (source) {
    // The profile and surface arrows have the same provider and valid time.
    // Keep the model clock visible when the arrows are disabled.
    const left = stacked ? x : x + width + 16
    const right = p.width - margin
    const room = right - left
    const split = !stacked && room < 220
    const stackOffset = Math.min(upper && simulations.length ? 148 : 128, 177 - credits.inset)
    const y = stacked ? height - (flight ? stackOffset : colors ? 88 : 60) : height - (flight && split ? 8 : 24)
    const align = stacked ? 'left' : 'right'
    const anchor = stacked ? left : right
    if (field) {
      const { title } = windLegend(field, aboveWindCut(volume, field, clipping(volume, settings, p).max[2]))
      const arrowLabel = flight && (estimate || upper) ? 'Arrows · ' + title : title
      text(ctx, arrowLabel, anchor, y - (split ? 30 : 15), align, ink.accent, '600 11px system-ui', room)
    }
    if (split) text(ctx, source.provider, anchor, y - 15, align, ink.text, '500 11px system-ui', room)
    text(
      ctx,
      (split ? '' : source.provider + ' · ') + windTime(source.time),
      anchor,
      y,
      align,
      ink.text,
      '500 11px system-ui',
      room,
    )
  }
  credits.rows.forEach((row, i) =>
    text(ctx, row, p.width - 13, p.height - 11 - credits.extra + i * 12, 'right', ink.soft, creditFont, p.width - 26),
  )
}

export function probeLabel(volume: RadarVolume, index: number, settings: StormSettings) {
  const { lines, location, peakIndex } = columnReading(volume, index, settings)
  if (peakIndex !== undefined && voxelHeightKm(volume, peakIndex) !== voxelHeightKm(volume, index)) {
    const prefix = volume.atmosphere ? 'Cell ' : isEstimated(volume) ? 'Est. echo ' : 'Echo '
    lines.unshift(prefix + sliceReading(volume, index))
  }
  return [...lines, location]
}

function probe(ctx: Context, p: Projection, volume: RadarVolume, index: number, settings: StormSettings) {
  const [x, y, z] = cellCenter(volume, index)
  const point = project(p, x, y, z)
  const floor = project(p, x, y, terrainFraction(volume, x, y) ?? 0)
  if (!inFront(p, point) || point.x < 0 || point.y < 0 || point.x > p.width || point.y > p.height) return
  if (inFront(p, floor)) line(ctx, point, floor, ink.strong)
  ctx.beginPath()
  ctx.arc(point.x, point.y, 5, 0, 2 * Math.PI)
  ctx.strokeStyle = ink.strong
  ctx.lineWidth = 2
  ctx.stroke()
  const labels = probeLabel(volume, index, settings)
  const width = Math.min(volume.satellite ? 164 : volume.datum === 'asl' ? 268 : 218, p.width - 8)
  const height = labels.length * 17 + 12
  const bottom = overFlightReadout(p, point) ? p.height - (p.width <= FLIGHT_STACK_WIDTH ? 190 : 144) : p.height - 4
  const top = clamp(point.y > height + 108 ? point.y - height - 14 : point.y + 12, 104, bottom - height)
  const right = top < 350 && p.width >= width + 62 ? 58 : 4
  const left = clamp(point.x - width / 2, 4, p.width - width - right)
  ctx.fillStyle = ink.plate
  ctx.beginPath()
  ctx.roundRect(left, top, width, height, 6)
  ctx.fill()
  text(ctx, labels[0], left + width / 2, top + 14, 'center', ink.strong, '600 12px system-ui', width - 10)
  for (let i = 1; i < labels.length; i++)
    text(ctx, labels[i], left + width / 2, top + 14 + i * 17, 'center', ink.soft, '500 11px system-ui', width - 10)
}

function wind(ctx: Context, p: Projection, volume: RadarVolume, towns: Pixel[], settings: StormSettings) {
  const field = stormWind(volume)
  if (!field) return
  const { grid } = field
  const { min, max } = clipping(volume, settings, p)
  const count = p.width > 720 ? 5 : 3
  const rows = Math.min(count, grid.height)
  const columns = Math.min(count, grid.width)
  const spacing = field.gust ? 60 : 32
  const anchor = (i: number, n: number, cells: number) => {
    const fraction = (i + 0.5) / n
    return isEstimated(volume) || volume.atmosphere ? (Math.floor(fraction * cells) + 0.5) / cells : fraction
  }
  const arrows: Pixel[] = []
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < columns; col++) {
      const x = anchor(col, columns, grid.width)
      const y = 1 - anchor(row, rows, grid.height)
      const z = windFraction(volume, field, x, y)
      if (x < min[0] || x > max[0] || y < min[1] || y > max[1] || !(z <= max[2])) continue
      const a = project(p, x, y, z)
      if (
        !inFront(p, a) ||
        a.x < spacing / 2 ||
        a.x > p.width - spacing / 2 ||
        a.y < 48 ||
        a.y > p.height - (p.width <= 540 ? 160 : 94)
      )
        continue
      if (overFlightReadout(p, a)) continue
      if (towns.some((town) => Math.abs(a.x - town.x) < 64 && Math.abs(a.y - town.y) < 38)) continue
      if (arrows.some((other) => Math.abs(a.x - other.x) < spacing && Math.abs(a.y - other.y) < 34)) continue
      const sample = sampleWind(volume, x, y, field)
      if (!sample || !(sample.u || sample.v)) continue
      const vector = windVector(volume, y, sample.u, sample.v)
      if (!vector) continue
      const b = project(p, x + vector.x, y + vector.y, z)
      if (!inFront(p, b)) continue
      arrows.push(a)
      const angle = Math.atan2(b.y - a.y, b.x - a.x)
      ctx.save()
      ctx.translate(a.x, a.y)
      ctx.rotate(angle)
      ctx.beginPath()
      ctx.moveTo(-10, 0)
      ctx.lineTo(10, 0)
      ctx.lineTo(4, 4)
      ctx.moveTo(10, 0)
      ctx.lineTo(4, -4)
      ctx.lineWidth = 3.5
      ctx.strokeStyle = ink.halo
      ctx.stroke()
      ctx.lineWidth = 1.75
      ctx.strokeStyle = ink.accent
      ctx.stroke()
      ctx.restore()
      text(ctx, windSpeedLabel(sample), a.x, a.y + 14)
    }
}

export interface AnnotationOptions {
  places: Place[]
  gridKm: number
  selected: number | null
  attribution: string
  message: string
  light?: boolean
}

export function annotate(
  ctx: Context,
  p: Projection,
  volume: RadarVolume,
  settings: StormSettings,
  options: AnnotationOptions,
) {
  ink = stormInk(!!options.light)
  const credits = creditLayout(ctx, p.width, options.attribution)
  const legendTop =
    p.height - credits.inset - (settings.wind && p.width <= 540 ? 118 : settings.rain || settings.lightning ? 83 : 65)
  const directions = settings.grid && p.flightMix < 0.5 ? axes(ctx, p, volume, legendTop) : []
  if (settings.section !== 'none') section(ctx, p, volume, settings)
  const markers = settings.cores ? coreTrails(ctx, p, volume, settings.threshold) : []
  const labels = settings.places ? towns(ctx, p, volume, options.places, markers, directions) : []
  if (settings.wind) wind(ctx, p, volume, [...labels, ...directions, ...markers], settings)
  if (options.selected !== null) probe(ctx, p, volume, options.selected, settings)
  legend(ctx, p, volume, settings, options.gridKm, credits)
  if (options.message) {
    const y = p.flightMix > 0.98 && p.width <= 600 ? Math.min(p.height * 0.5, p.height - 198) : p.height * 0.5
    text(ctx, options.message, p.width / 2, Math.max(14, y), 'center', ink.strong, '600 13px system-ui')
  }
}
