import type { Earthquake } from './earthquakes'
import { BODY_WAVES, camera, localKm, waveSections, type Volume } from './seismic'

/** Reproject the studio's Natural Earth polygons just once per epicentre.
 * Skip distant polygons so lines crossing the antipode cannot enter the plot. */
export function landPath(data: GeoJSON.GeoJSON, origin: GeoJSON.Position) {
  const path = new Path2D()
  if (data.type !== 'FeatureCollection') return path
  for (const { geometry: g } of data.features) {
    const polygons = g.type === 'MultiPolygon' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates] : []
    for (const polygon of polygons) {
      if (!polygon[0]?.some((p) => localKm(origin, p).distance < 3000)) continue
      for (const ring of polygon) {
        ring.forEach((p, i) => {
          const { east, north } = localKm(origin, p)
          if (!i) path.moveTo(east, north)
          else path.lineTo(east, north)
        })
        path.closePath()
      }
    }
  }
  return path
}

const turn = Math.PI * 2
type View = ReturnType<typeof camera>
type Ctx = CanvasRenderingContext2D

function horizontal(ctx: Ctx, view: View, z: number, r: number) {
  const { x, y } = view.project(0, 0, z)
  ctx.beginPath()
  ctx.ellipse(x, y, r * view.scale, r * view.scale * view.tilt, 0, 0, turn)
}

function waves(ctx: Ctx, view: View, { radius, bottom }: Volume, depth: number, seconds: number, light: boolean) {
  for (const wave of BODY_WAVES) {
    const { speed } = wave
    const color = light ? wave.onLight : wave.color
    const sections = waveSections(depth, speed * seconds, radius, bottom)
    for (const section of sections) {
      ctx.strokeStyle = color + '56'
      ctx.lineWidth = 0.8
      for (let i = 0; i < 16; i++) {
        const a = (i * turn) / 16
        ctx.beginPath()
        section.forEach(({ z, distance: d }, j) => {
          const { x, y } = view.project(Math.cos(a) * d, Math.sin(a) * d, z)
          if (!j) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        })
        ctx.stroke()
      }
      section.forEach(({ z, distance }, i) => {
        if (i % 4 !== 0) return
        horizontal(ctx, view, z, distance)
        ctx.lineWidth = z === 0 ? 1.7 : 0.8
        ctx.strokeStyle = z === 0 ? color : color + '90'
        ctx.fillStyle = color + (z === 0 ? '22' : '09')
        ctx.fill()
        ctx.stroke()
      })
    }
  }
}

const DARK = {
  centre: '#1d354d',
  rim: '#061020',
  wall: '#4c8cc54a',
  wallMiddle: '#2f649023',
  floor: '#0b172995',
  frame: '#7fb0ca80',
  ring: '#9bc5e444',
  sea: '#184b67a8',
  land: '#6fada5a8',
  shore: '#a3d0ca96',
  edge: '#94d8ea',
  text: '#f0f8ff',
  plate: '#0a192ded',
}
const LIGHT: typeof DARK = {
  centre: '#ffffff',
  rim: '#dde8f0',
  wall: '#5a91b83d',
  wallMiddle: '#a9c8dc24',
  floor: '#c9d8e399',
  frame: '#4f7d9a99',
  ring: '#4f7d9a4d',
  sea: '#b7d3e3b8',
  land: '#8dbbaec4',
  shore: '#4d8379',
  edge: '#2f7396',
  text: '#10283d',
  plate: '#fffffff0',
}

export function drawVolume(
  ctx: Ctx,
  w: number,
  h: number,
  view: View,
  volume: Volume,
  focus: Earthquake,
  land: Path2D | null,
  seconds: number,
  light = false,
) {
  const ink = light ? LIGHT : DARK
  const { project, scale, tilt } = view
  const { radius, bottom, points } = volume
  const { x, y } = project(0, 0, 0)
  const floor = project(0, 0, bottom).y,
    span = scale * radius
  const bg = ctx.createRadialGradient(x, y, 0, x, y, Math.max(w, h) * 0.67)
  bg.addColorStop(0, ink.centre)
  bg.addColorStop(1, ink.rim)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)
  ctx.font = '11px system-ui,sans-serif'
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  const wall = ctx.createLinearGradient(x - span, 0, x + span, 0)
  wall.addColorStop(0, ink.wall)
  wall.addColorStop(0.5, ink.wallMiddle)
  wall.addColorStop(1, ink.wall)
  ctx.beginPath()
  ctx.ellipse(x, y, span, span * tilt, 0, Math.PI, turn)
  ctx.ellipse(x, floor, span, span * tilt, 0, 0, Math.PI)
  ctx.closePath()
  ctx.fillStyle = wall
  ctx.fill()
  ctx.strokeStyle = ink.frame
  ctx.lineWidth = 1
  ctx.stroke()
  horizontal(ctx, view, bottom, radius)
  ctx.fillStyle = ink.floor
  ctx.fill()
  const ticks = Math.max(1, Math.min(4, Math.floor((floor - y) / 23)))
  for (let i = 0; i <= ticks; i++) {
    const z = (i / ticks) * bottom
    const labelY = project(0, 0, z).y
    horizontal(ctx, view, z, radius)
    ctx.strokeStyle = ink.ring
    ctx.stroke()
    ctx.fillStyle = ink.text
    ctx.fillText(String(Math.round(z)), x - span - 7, labelY)
    ctx.fillRect(x - span - 4, labelY, 4, 1)
  }
  ctx.fillText('km', x - span - 7, y - 17)
  ctx.strokeStyle = ink.ring
  for (let i = 0; i < 24; i++) {
    const a = (i * turn) / 24
    const p = project(radius * Math.cos(a), radius * Math.sin(a), 0)
    ctx.beginPath()
    ctx.moveTo(p.x, p.y)
    ctx.lineTo(p.x, p.y + (floor - y))
    ctx.stroke()
  }
  horizontal(ctx, view, 0, radius)
  ctx.fillStyle = ink.sea
  ctx.fill()
  if (land) {
    ctx.save()
    ctx.clip()
    ctx.transform(...view.surface)
    ctx.fillStyle = ink.land
    ctx.strokeStyle = ink.shore
    ctx.lineWidth = 1 / scale
    ctx.fill(land, 'evenodd')
    ctx.stroke(land)
    ctx.restore()
  }
  ctx.save()
  ctx.strokeStyle = ink.frame
  ctx.setLineDash([3, 4])
  for (const fraction of [0.25, 0.5, 0.75]) {
    horizontal(ctx, view, 0, radius * fraction)
    ctx.stroke()
  }
  for (let i = 0; i < 8; i++) {
    const a = (i * turn) / 8
    const p = project(Math.cos(a) * radius, Math.sin(a) * radius, 0)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
  }
  ctx.restore()
  horizontal(ctx, view, 0, radius)
  ctx.strokeStyle = ink.edge
  ctx.stroke()
  if (focus.depth !== undefined) waves(ctx, view, volume, focus.depth, seconds, light)
  const hits = points
    .map(({ event, east, north, depth }) => ({
      event,
      ...project(east, north, depth),
      surfaceY: project(east, north, 0).y,
      size: event === focus ? 6 : Math.min(6, Math.max(2.3, event.magnitude - 0.75)),
    }))
    .sort((a, b) => b.far - a.far)
  for (const p of hits) {
    ctx.lineWidth = 1
    ctx.strokeStyle = p.event === focus ? ink.text : p.event.color + '77'
    ctx.beginPath()
    ctx.moveTo(p.x, p.surfaceY)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
  }
  ctx.strokeStyle = ink.text
  ctx.beginPath()
  ctx.ellipse(x, y, 9, 9 * tilt, 0, 0, turn)
  ctx.stroke()
  for (const p of hits) {
    const { event, size: r } = p
    const dot = ctx.createRadialGradient(p.x - r / 3, p.y - r / 3, 0, p.x, p.y, r * 1.25)
    dot.addColorStop(0, '#fff9f5')
    dot.addColorStop(0.45, event.color)
    dot.addColorStop(1, '#443057')
    ctx.fillStyle = dot
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, 0, turn)
    ctx.fill()
    ctx.strokeStyle = event === focus ? ink.text : '#151c2e'
    ctx.stroke()
  }
  const selected = hits.find((p) => p.event === focus)
  if (selected) {
    const p = selected
    ctx.strokeStyle = ink.text
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.arc(x, p.y, p.size + 4, 0, turn)
    ctx.moveTo(x + 9, p.y + 5)
    ctx.lineTo(x + 23, p.y + 24)
    ctx.lineTo(x + 31, p.y + 24)
    ctx.stroke()
    ctx.textAlign = 'left'
    ctx.fillStyle = ink.plate
    ctx.beginPath()
    ctx.roundRect(x + 31, p.y + 13, 46, 22, 6)
    ctx.fill()
    ctx.fillStyle = ink.text
    ctx.font = '600 12px system-ui,sans-serif'
    ctx.fillText('M' + focus.magnitude.toFixed(1), x + 37, p.y + 24)
  }
  // Independent plan compass, free of the vertical exaggeration.
  const dx = view.surface[2] / scale,
    dy = -view.surface[0] / scale
  const u = w - 35,
    v = 36
  ctx.textAlign = 'center'
  ctx.fillStyle = ink.text
  ctx.fillText('N', u + dx * 22, v + dy * 22)
  ctx.beginPath()
  ctx.moveTo(u + dx * 13, v + dy * 13)
  ctx.lineTo(u - dy * 4 - dx * 6, v + dx * 4 - dy * 6)
  ctx.lineTo(u + dy * 4 - dx * 6, v - dx * 4 - dy * 6)
  ctx.fill()
  return hits.reverse()
}
