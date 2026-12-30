import { CITY_CELL, CITY_SPAN, CITY_N, type CitySite, type CityPoint, type CityGrid } from './types'
import { colorFor, rainIndex, RAIN_SCALE, WIND_SCALE, type CityFrame } from './scenario'
import { cityArrival } from './quake'

export const HALF = CITY_SPAN / 2
export function path2D(rings: CityPoint[][]) {
  const path = new Path2D()
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const [x, y] = ring[i]
      if (i === 0) path.moveTo(x, y)
      else path.lineTo(x, y)
    }
    path.closePath()
  }
  return path
}
function surfaceCanvas(size: number) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')!
  ctx.translate(size / 2, size / 2)
  ctx.scale(size / CITY_SPAN, -size / CITY_SPAN)
  return ctx
}
/** Paint the constant cartography once. Both renderers use north-up, metre coordinates. */
export function cityBase(site: CitySite, night: boolean) {
  const ctx = surfaceCanvas(1536)
  ctx.fillStyle = night ? '#1c2a3d' : '#5e7480'
  ctx.fillRect(-HALF, -HALF, CITY_SPAN, CITY_SPAN)
  ctx.fillStyle = night ? '#163531' : '#50866c'
  for (const park of site.features.parks) ctx.fill(path2D(park), 'evenodd')
  ctx.fillStyle = night ? '#0e3b56' : '#207698'
  for (const water of site.features.water) ctx.fill(path2D(water), 'evenodd')
  const roads = site.features.roads.map(({ points, width }) => {
    const path = new Path2D()
    for (const [x, y] of points) path.lineTo(x, y)
    return { path, width }
  })
  ctx.lineCap = ctx.lineJoin = 'round'
  for (const border of [true, false]) {
    ctx.strokeStyle = border ? (night ? '#807459' : '#92a2aa') : night ? '#282f41' : '#404f5c'
    for (const { path, width } of roads) {
      ctx.lineWidth = width + (border ? 2 : 0)
      ctx.stroke(path)
    }
  }
  ctx.setLineDash([4, 5])
  ctx.strokeStyle = night ? '#eacc91' : '#b8b5aa'
  ctx.lineWidth = 0.9
  for (const { path, width } of roads) if (width > 6) ctx.stroke(path)
  ctx.setLineDash([])
  // Layered broad strokes approximate soft contact shadows without a per-frame shadow pass.
  for (const b of site.features.buildings) {
    if (b.baseHeight) continue
    const path = path2D(b.rings)
    ctx.strokeStyle = 'rgba(3,15,31,0.15)'
    ctx.lineWidth = 10
    ctx.stroke(path)
    ctx.lineWidth = 4
    ctx.stroke(path)
    ctx.fillStyle = '#233347'
    ctx.fill(path, 'evenodd')
  }
  return ctx.canvas
}

export function surfaceKey(frame: CityFrame) {
  const { simulation, time, night, scenario: s, showField } = frame
  const choice = s.mode === 'rain' ? rainIndex(time) : s.mode === 'wind' ? s.speed : Math.min(time, 3.6)
  return [simulation.mode, night, showField, showField ? choice : '', s.bearing].join('/')
}
/** A cell has one value. Avoid smearing maxima into adjacent dry or blocked cells. */
export function fieldSurface(grid: CityGrid, frame: CityFrame) {
  const ctx = surfaceCanvas(CITY_N)
  const { simulation, time, scenario: s } = frame
  if (!frame.showField) return ctx.canvas
  const rain = simulation.mode === 'rain' ? simulation.frames[rainIndex(time)] : null
  ctx.globalAlpha = simulation.mode === 'wind' ? 0.52 : 0.9
  for (let i = 0; i < CITY_N * CITY_N; i++) {
    if (grid.buildings[i] > 0) continue
    const col = i % CITY_N,
      row = Math.floor(i / CITY_N)
    const x = col * CITY_CELL - HALF,
      y = HALF - row * CITY_CELL
    let color: string | null = null
    if (simulation.mode === 'wind') {
      const { east, north } = simulation.wind
      color = colorFor(Math.hypot(east[i], north[i]) * s.speed, WIND_SCALE)
    } else if (rain) {
      if (!grid.water[i]) color = colorFor(rain.depth[i], RAIN_SCALE)
    } else {
      const delay = time - cityArrival(x + CITY_CELL / 2, y - CITY_CELL / 2, s.bearing)
      if (delay > 0) color = delay < 0.12 ? '#ffdf87' : '#734866'
    }
    if (color) {
      ctx.fillStyle = color
      ctx.fillRect(x, y - CITY_CELL, CITY_CELL, CITY_CELL)
    }
  }
  return ctx.canvas
}

export function footprintCentre(ring: CityPoint[]): CityPoint {
  let west = HALF,
    east = -HALF,
    south = HALF,
    north = -HALF
  for (const [x, y] of ring) {
    west = Math.min(west, x)
    east = Math.max(east, x)
    south = Math.min(south, y)
    north = Math.max(north, y)
  }
  return [(west + east) / 2, (north + south) / 2]
}
