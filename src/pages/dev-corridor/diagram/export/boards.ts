import { documentTitle } from '@/lib/documentTitle'
import { SATELLITE_ATTRIBUTION } from '@/lib/geo/satellite'
import { type Project, distanceText, months } from '../model'
import { clockText, solarDay, offsetText } from '../sun'
import { canvas2d } from '../render/plan'
import type { DiagramViewer } from '../render/viewer'
import { photoStyle } from '../state/web'
import { profile, shadowNote } from './profile'
import { boardGrid, boardNames, boardSummary, layouts, seasonFrames, studyFrame, themed, type Options } from './options'

export type Session = ReturnType<DiagramViewer['batch']>
type FrameSize = { width: number; height: number }
const timeAt = (p: Project, minute: number) => ({ ...p, clock: { ...p.clock, minute } })
export const credit = (p: Project, source: string) =>
  [
    source,
    photoStyle(p.style.basemap) ? SATELLITE_ATTRIBUTION : null,
    p.site.source === 'world' && (p.style.terrain || p.style.show.contours) ? 'Mapzen terrain' : null,
    p.wind.asOf ? 'Weather data by Open-Meteo' : null,
  ]
    .filter(Boolean)
    .join('   ·   ')

export function stamp(canvas: HTMLCanvasElement, p: Project, source: string) {
  const c = canvas.getContext('2d')!
  const { width: w, height: h } = canvas
  const k = Math.max(0.65, Math.min(w / 930, h / 650))
  const text = credit(p, source)
  c.save()
  c.font = '500 ' + 10 * k + 'px system-ui'
  const size = Math.min(w - 24 * k, c.measureText(text).width + 14 * k)
  c.fillStyle = p.style.ink.paper + 'ed'
  c.fillRect(w - size - 11 * k, h - 24 * k, size, 17 * k)
  c.fillStyle = p.style.ink.text
  c.textAlign = 'right'
  c.textBaseline = 'middle'
  c.fillText(text, w - 18 * k, h - 16 * k, size - 14 * k)
  c.restore()
  return canvas
}

/** Compare lit and unshaded renders for each time. Only the shadow loss is multiplied
 * into the common frame, keeping the paper, building faces and street colours stable. */
export function blendShadows(
  out: Uint8ClampedArray,
  lit: Uint8ClampedArray,
  shaded: Uint8ClampedArray,
  strength = 0.3,
) {
  for (let i = 0; i < out.length; i += 4) {
    for (let j = i; j < i + 3; j++) {
      if (lit[j] > 0 && shaded[j] < lit[j]) out[j] *= 1 - (strength * (lit[j] - shaded[j])) / lit[j]
    }
  }
}
function composite(batch: Session, p: Project, o: Options, size: FrameSize) {
  const { width, height } = size
  const middle = o.times[Math.floor(o.times.length / 2)]
  const mid = timeAt(p, middle)
  const unshaded = (project: Project) => ({ ...project, style: { ...project.style, shadow: 0 } })
  const result = batch.capture({ ...size, p: unshaded(mid), layer: 'scene' })
  const c = result.getContext('2d')!
  const pixels = c.getImageData(0, 0, width, height)
  const sample = (project: Project) => {
    const frame = batch.capture({ ...size, p: project, layer: 'scene' })
    const data = frame.getContext('2d')!.getImageData(0, 0, width, height).data
    frame.width = 1
    return data
  }
  const day = solarDay(p.site, p.clock)
  for (const minute of o.times) {
    if (day.at(minute).altitude <= 0) continue
    const at = timeAt(p, minute)
    blendShadows(pixels.data, sample(unshaded(at)), sample(at))
  }
  c.putImageData(pixels, 0, 0)
  const overlay = batch.capture({
    ...size,
    p: { ...mid, style: { ...mid.style, show: { ...mid.style.show, sun: true, hours: false } } },
    hud: false,
    layer: 'overlay',
    suns: o.times,
  })
  c.drawImage(overlay, 0, 0)
  return result
}

function legend(c: CanvasRenderingContext2D, p: Project, index: number, x: number, y: number, w: number, font: number) {
  const k = p.style.ink
  const labels = [
    [
      [k.education, 'Education'],
      [k.health, 'Health'],
      [k.civic, 'Civic'],
      [k.utility, 'Utility'],
    ],
    [
      [k.road, 'Main roads'],
      [k.secondary, 'Secondary'],
      [k.local, 'Local streets'],
    ],
    [
      [k.path, 'Sun path'],
      [k.wind, p.wind.asOf ? 'Model wind' : 'Manual wind'],
      [k.compass, 'Compass'],
    ],
    [
      [k.park, 'Parks'],
      [k.tree, 'Trees'],
      [k.water, 'Water'],
    ],
  ][index]
  c.font = '500 ' + font + 'px system-ui'
  const col = w / labels.length
  labels.forEach(([colour, label], i) => {
    const at = x + i * col
    c.fillStyle = colour
    c.fillRect(at, y - font * 0.45, font * 0.9, font * 0.9)
    c.strokeStyle = k.text + '55'
    c.lineWidth = font * 0.045
    c.strokeRect(at, y - font * 0.45, font * 0.9, font * 0.9)
    c.fillStyle = k.text
    c.fillText(label, at + font * 1.25, y, col - 1.45 * font)
  })
}
export function sheet(batch: Session, study: Project, source: string, o: Options, size: FrameSize) {
  const p = themed(study, o)
  if (o.layout === 'frame') return stamp(batch.capture({ ...size, p, hud: o.notes }), p, source)
  const { width: w, height: h } = size
  const { ink } = p.style
  const c = canvas2d(w, h)
  const k = Math.min(w, h) / 1000
  const portrait = h > w
  const seasons = o.layout === 'seasons' ? seasonFrames(p, o) : undefined
  const count = seasons?.length ?? (o.layout === 'analysis' ? 4 : o.layout === 'sequence' ? o.times.length : 1)
  const { columns, rows } = boardGrid(count, portrait)
  const pad = 38 * k,
    gap = 18 * k,
    top = 146 * k,
    bottom = 62 * k
  const cellWidth = Math.floor((w - pad * 2 - gap * (columns - 1)) / columns)
  const surplus = h - top - bottom - cellWidth * 0.92 - 88 * k
  const chartHeight = o.layout === 'sequence' && rows === 1 && surplus >= 170 * k ? Math.min(surplus, 248 * k) : 0
  const cellHeight = Math.floor((h - top - bottom - gap * (rows - 1) - chartHeight - (chartHeight ? 28 * k : 0)) / rows)
  const day = solarDay(p.site, p.clock)
  const sun = day.at(p.clock.minute)
  const title = documentTitle(p.title, p.name)
  const right = w - pad
  const line = (x: number, y: number, end: number) => {
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(end, y)
    c.strokeStyle = ink.text + '55'
    c.lineWidth = k
    c.stroke()
  }
  function words(
    text: string,
    x: number,
    y: number,
    font: number,
    weight: number,
    max: number,
    align: CanvasTextAlign = 'left',
    colour = ink.text,
  ) {
    c.textAlign = align
    c.fillStyle = colour
    c.font = weight + ' ' + font * k + 'px system-ui, sans-serif'
    c.fillText(text, x, y, Math.max(max, 1))
  }
  c.fillStyle = ink.paper
  c.fillRect(0, 0, w, h)
  c.textBaseline = 'middle'
  c.fillStyle = ink.path
  c.fillRect(pad, 27 * k, 25 * k, 5 * k)
  words('PGMAPS    /    SITE DIAGRAM', pad + 37 * k, 30 * k, 13, 700, w * 0.4)
  words(title, pad, 73 * k, 42, 600, w * 0.61)
  words(
    (p.site.name === title ? p.site.zone : p.site.name) +
      '   ·   ' +
      p.site.lat.toFixed(4) +
      '°, ' +
      p.site.lng.toFixed(4) +
      '°   ·   ' +
      distanceText(p.radius, p.units) +
      ' radius',
    pad,
    111 * k,
    15,
    450,
    w * 0.61,
  )
  words(layouts[o.layout].toUpperCase(), right, 35 * k, 15, 650, w * 0.34, 'right')
  words(
    seasons
      ? p.clock.date.slice(0, 4) + '   /   Local time'
      : p.clock.date + '   /   ' + offsetText(day.offsetAt(sun.moment)),
    right,
    74 * k,
    20,
    550,
    w * 0.33,
    'right',
  )
  words(
    seasons ? 'June    ·    September    ·    December' : 'Sunrise  ' + day.morning + '     Sunset  ' + day.evening,
    right,
    110 * k,
    14,
    450,
    w * 0.33,
    'right',
  )
  line(pad, 132 * k, right)
  for (let i = 0; i < count; i++) {
    const x = pad + (i % columns) * (cellWidth + gap),
      y = top + Math.floor(i / columns) * (cellHeight + gap)
    const seasonal = seasons?.[i]
    const sequence = o.layout === 'sequence' || !!seasonal,
      analysis = o.layout === 'analysis'
    const project = seasonal
      ? { ...p, clock: { ...p.clock, ...seasonal } }
      : analysis
        ? studyFrame(p, o, i)
        : sequence
          ? timeAt(p, o.times[i])
          : p
    const state = (seasonal ? solarDay(p.site, project.clock) : day).at(project.clock.minute)
    const prefix = seasonal
      ? months[Number(seasonal.date.slice(5, 7)) - 1] + ' ' + seasonal.date.slice(-2) + '   /   '
      : ''
    const frameLabel = analysis
      ? boardNames[i]
      : sequence
        ? prefix + state.time
        : o.times.map(clockText).join('   /   ')
    const sub = analysis
      ? boardSummary[i]
      : sequence
        ? state.altitude > 0
          ? 'Altitude ' + state.altitude.toFixed(1) + '°    ·    Azimuth ' + state.azimuth.toFixed(1) + '°'
          : 'Sun below the horizon'
        : 'Shadows combined at 30% per pass'
    const band = analysis || chartHeight ? 94 : 66
    const frameSize = { width: cellWidth, height: Math.max(1, Math.round(cellHeight - band * k)) }
    const frame =
      o.layout === 'composite'
        ? composite(batch, p, o, frameSize)
        : batch.capture({
            ...frameSize,
            p: project,
            hud: false,
            units: Math.min(frameSize.width / 770, frameSize.height / 610),
          })
    c.drawImage(frame, x, y)
    frame.width = 1
    const base = y + frameSize.height
    line(x, base, x + cellWidth)
    words(String(i + 1).padStart(2, '0'), x, base + 21 * k, 14, 700, 28 * k, 'left', ink.path)
    words(frameLabel, x + 35 * k, base + 20 * k, 22, 620, cellWidth - 36 * k)
    words(sub, x, base + 47 * k, 14, 430, cellWidth - 3 * k)
    if (chartHeight) words(shadowNote(p, state.altitude), x, base + 70 * k, 13, 530, cellWidth - 3 * k)
    if (analysis) legend(c, project, i, x, base + 72 * k, cellWidth, 14 * k)
  }
  if (chartHeight) {
    const top = h - bottom - chartHeight
    line(pad, top - 9 * k, right)
    profile(c, p, day, o.times, { left: pad, top, width: w - 2 * pad, height: chartHeight, k })
  }
  line(pad, h - 48 * k, right)
  words(credit(p, source), pad, h - 26 * k, 12, 450, w * 0.73)
  words(
    'Study diagram   /   ' + (p.style.footprint === 'circle' ? 'Circular' : 'Square') + ' extent',
    right,
    h - 26 * k,
    12,
    570,
    w * 0.22,
    'right',
  )
  return c.canvas
}
