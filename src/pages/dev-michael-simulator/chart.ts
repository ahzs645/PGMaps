import { clamp, legs, type Location } from './core/route'
import { stops, type StopId } from './core/trip'
import { height, width, west, east, south, north, type Elevations } from './relief'

const charts = new WeakMap<Elevations, HTMLCanvasElement>()
const spanX = east - west,
  spanY = north - south
export const mercator = (degrees: number) => (Math.asinh(Math.tan((degrees * Math.PI) / 180)) * 180) / Math.PI
const yNorth = mercator(north)
const span = yNorth - mercator(south)

/** Resample the public-domain elevation grid into the map's projection.
 * Northwest illumination plus a second, broad slope gives the little
 * dashboard and the big map the same ridges, even without a tile server. */
export function shadedRelief(grid: Elevations) {
  const cached = charts.get(grid)
  if (cached) return cached
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = Math.round((span * width) / spanX)
  const ctx = canvas.getContext('2d')!
  const im = ctx.createImageData(width, canvas.height)
  const pixels = im.data
  const dem = grid.data
  for (let y = 0; y < canvas.height; y++) {
    const lat = (Math.atan(Math.sinh(((yNorth - (span * (y + 0.5)) / canvas.height) * Math.PI) / 180)) * 180) / Math.PI
    const row = clamp(((north - lat) * height) / spanY - 0.5, 3, height - 4)
    const line = Math.floor(row) * width
    const f = row - Math.floor(row)
    for (let x = 0; x < width; x++) {
      const i = line + clamp(x, 3, width - 4)
      const g = dem[i] * (1 - f) + dem[i + width] * f
      const dx = (dem[i + 1] - dem[i - 1]) * (1 - f) + (dem[i + 1 + width] - dem[i - 1 + width]) * f
      const dy = (dem[i + width] - dem[i - width]) * (1 - f) + (dem[i + 2 * width] - dem[i]) * f
      const ridge = dem[i + 3] - dem[i - 3] + dem[i + width * 3] - dem[i - width * 3]
      const light = clamp((dx + dy) * 2.06 + ridge * 0.59, -38, 75)
      const tint = clamp((g - 46) / 110)
      const k = (y * width + x) * 4
      pixels[k] = 25 + 64 * tint + light
      pixels[k + 1] = 44 + 50 * tint + light
      pixels[k + 2] = 46 + 39 * tint + light * 0.94
      pixels[k + 3] = 255
    }
  }
  ctx.putImageData(im, 0, 0)
  charts.set(grid, canvas)
  return canvas
}

export const border: [number, number][] = [
  [-120, 40],
  [-120, 39],
  [-114.634, 35],
]

export const towns: Partial<Record<StopId, string>> = {
  reno: 'Reno',
  carson: 'Carson City',
  minden: 'Minden',
  yerington: 'Yerington',
  hawthorne: 'Hawthorne',
  luning: 'Luning',
  mina: 'Mina',
  tonopah: 'Tonopah',
  goldfield: 'Goldfield',
  goldpoint: 'Gold Point',
  beatty: 'Beatty',
  crystal: 'Crystal',
  pahrump: 'Pahrump',
  vegas: 'Las Vegas',
}

export const mapColours = {
  trail: '#ffb64d',
  done: '#fff4cc',
  transfer: '#e6e4d6',
  camp: '#8ae5c6',
  repair: '#ff8971',
  ink: '#131d21',
}

export function drawInset(canvas: HTMLCanvasElement, grid: Elevations | null, loc: Location, full = false) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  if (!w || !h) return
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }
  const scale = full ? Math.min(w / 5.63, h / 5.68) : Math.min(w, h) * 1.29
  const cx = full ? -117.495 : loc.lng
  const cy = full ? mercator(37.79) : mercator(loc.lat)
  const pos = ([lng, lat]: readonly number[]) =>
    [w / 2 + (lng - cx) * scale, h / 2 + (cy - mercator(lat)) * scale] as const
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = '#1b3033'
  ctx.fillRect(0, 0, w, h)
  const [left, top] = pos([west, north])
  if (grid) ctx.drawImage(shadedRelief(grid), left, top, scale * spanX, span * scale)
  const path = (points: readonly (readonly number[])[], tint: string, thickness: number, dash = false) => {
    ctx.strokeStyle = tint
    ctx.lineWidth = thickness
    ctx.setLineDash(dash ? [3, 4] : [])
    ctx.beginPath()
    for (const pt of points) ctx.lineTo(...pos(pt))
    ctx.stroke()
  }
  ctx.lineJoin = ctx.lineCap = 'round'
  path(border, 'rgba(255,255,255,.43)', 1, true)
  for (const leg of legs) path(leg.points, mapColours.ink, 4.6, leg.transfer)
  for (const [i, leg] of legs.entries())
    path(
      leg.points,
      leg.transfer ? mapColours.transfer : i < loc.index ? mapColours.done : mapColours.trail,
      leg.transfer ? 1.42 : 2.48,
      leg.transfer,
    )
  ctx.setLineDash([])
  const dot = (x: number, y: number, r: number, fill: string, stroke = mapColours.ink) => {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle = fill
    ctx.strokeStyle = stroke
    ctx.lineWidth = 1.66
    ctx.fill()
    ctx.stroke()
  }
  for (const stop of stops) {
    const [x, y] = pos(stop.point)
    if (!full || stop.kind === 'camp' || stop.kind === 'repair') {
      dot(
        x,
        y,
        stop.kind === 'camp' ? 3.7 : 2.65,
        stop.kind === 'camp' ? mapColours.camp : stop.kind === 'repair' ? mapColours.repair : mapColours.done,
      )
    }
  }
  ctx.textBaseline = 'middle'
  ctx.font = '600 ' + (full ? 12 : w < 150 ? 9 : 10) + 'px system-ui'
  const shown: number[] = []
  for (const stop of stops) {
    const label = towns[stop.id]
    if (!label || (!full && w < 130)) continue
    const [x, y] = pos(stop.point)
    if (x < -4 || x > w + 4 || y < 7 || y > h - (full ? 7 : 28) || shown.some((t) => Math.abs(t - y) < 14)) continue
    const flip =
      x + 12 + ctx.measureText(label).width > w - 5 ||
      (full && ['minden', 'carson', 'hawthorne', 'goldpoint', 'pahrump'].includes(stop.id))
    ctx.textAlign = flip ? 'right' : 'left'
    ctx.fillStyle = '#fff7e6'
    ctx.strokeStyle = 'rgba(10,24,24,.85)'
    ctx.lineWidth = 3.4
    const tx = x + (flip ? -13 : 13)
    ctx.strokeText(label, tx, y)
    ctx.fillText(label, tx, y)
    if (full) dot(x, y, 3.2, mapColours.done)
    shown.push(y)
  }
  ctx.save()
  ctx.translate(...pos([loc.lng, loc.lat]))
  ctx.rotate((loc.heading * Math.PI) / 180)
  dot(0, 0, 13, '#ffad3448', 'rgba(255,186,91,.63)')
  ctx.beginPath()
  ctx.moveTo(0, -9.5)
  ctx.lineTo(6.5, 6.18)
  ctx.lineTo(0, 3.4)
  ctx.lineTo(-6.5, 6.18)
  ctx.closePath()
  ctx.strokeStyle = mapColours.ink
  ctx.lineWidth = 3.8
  ctx.stroke()
  ctx.strokeStyle = '#fff6d9'
  ctx.lineWidth = 1.52
  ctx.fillStyle = '#ff8f23'
  ctx.fill()
  ctx.stroke()
  ctx.restore()
}
