import { contourPaths } from '../contours'
import { NETWORKS } from '../../city/cityModel'
import type { Outline, XY } from '../../city/sceneData'
import type { Context, Street } from '../site'
import type { Project, Style } from '../model'
import type { Photo } from '../world'
import { preset, type Palette } from '../palettes'

export function canvas2d(width: number, height: number = width) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('Unable to create a drawing canvas.')
  return ctx
}
export function roadStyle(s: Style, kind: Street['kind'], ink: Palette = s.ink) {
  const major = kind === 'primary',
    middle = kind === 'secondary'
  const width = major ? 15 : middle ? 10 : kind === 'trail' ? 2 : kind === 'rail' ? 3 : 6
  const key = major ? 'primary' : middle ? 'secondary' : 'local'
  const colour = !s.split || major ? ink.road : middle ? ink.secondary : kind === 'rail' ? ink.edge : ink.local
  return { colour, width: width * s.roadWidth, visible: s.show.roads && (!s.split || s.show[key]) }
}

function groundInk(s: Style) {
  const ids: Partial<Record<Style['basemap'], number>> = {
    light: 2,
    dark: 4,
    streets: 9,
    outdoors: 16,
    day: 26,
    night: 22,
  }
  const id = ids[s.basemap]
  return id ? preset(id).ink : s.ink
}

/** Paint once in geographic coordinates. The ground mesh carries this texture through a tilt, a pan and a date change. */
export function paintPlan(data: Context, p: Project, photo?: Photo) {
  const { radius: r, style: s } = p,
    { show, ink } = s
  const palette = groundInk(s)
  const c = canvas2d(s.quality === 'low' ? 1024 : 2048)
  const scale = c.canvas.width / (2 * r)
  c.scale(scale, scale)
  c.translate(r, r)
  c.lineCap = 'round'
  c.lineJoin = 'round'
  const fill = (colour: string, opacity = 1) => {
    c.fillStyle = colour
    c.globalAlpha = opacity
    c.fillRect(-r, -r, 2 * r, 2 * r)
  }
  const path = (line: XY[]) => line.forEach(([x, z], i) => (i ? c.lineTo(x, z) : c.moveTo(x, z)))
  function area(rings: Outline, colour: string, opacity: number, stroke?: string) {
    c.globalAlpha = opacity
    c.beginPath()
    rings.forEach((ring) => {
      path(ring)
      c.closePath()
    })
    c.fillStyle = colour
    c.fill('evenodd')
    if (stroke) {
      c.lineWidth = 0.6
      c.strokeStyle = stroke
      c.stroke()
    }
  }
  function draw(line: XY[], colour: string, width: number, opacity = 1) {
    c.beginPath()
    path(line)
    c.lineWidth = width
    c.strokeStyle = colour
    c.globalAlpha = opacity
    c.stroke()
  }
  fill(ink.paper)
  if (s.basemap !== 'none') fill(palette.ground, s.mapOpacity)
  if (photo) {
    c.globalAlpha = s.mapOpacity
    c.drawImage(photo.canvas, -photo.radius, -photo.radius, 2 * photo.radius, 2 * photo.radius)
  }
  if (show.zones) data.zones.forEach((z) => area(z, ink.base, 0.35, ink.edge))
  if (show.parks) for (const park of data.parks) area(park, palette.park, s.parkOpacity)
  if (show.water) for (const river of data.water) area(river, palette.water, s.waterOpacity)
  if (show.flood) for (const flood of data.flood) area(flood, ink.civic, 0.23, ink.civic)
  if (show.roads) {
    const roads = data.roads.map((road) => ({ ...road, ...roadStyle(s, road.kind, palette) })).filter((r) => r.visible)
    for (const road of roads) draw(road.path, palette.edge, road.width + Math.max(r / 400, 0.55), s.roadOpacity * 0.31)
    for (const road of roads.sort((a, b) => a.width - b.width)) {
      if (road.kind === 'trail') c.setLineDash([4, 3])
      draw(road.path, road.colour, road.width, s.roadOpacity)
      c.setLineDash([])
    }
    for (const road of roads) {
      if (road.kind === 'primary' || road.kind === 'rail') {
        c.setLineDash(road.kind === 'rail' ? [1, 6] : [6, 5])
        draw(
          road.path,
          road.kind === 'rail' ? palette.ground : palette.paper,
          road.kind === 'rail' ? 4.8 : 0.8,
          s.roadOpacity * 0.75,
        )
        c.setLineDash([])
      }
    }
  }
  if (show.lights) {
    c.fillStyle = ink.hour
    c.globalAlpha = 1
    for (const [x, z] of data.lights) {
      c.beginPath()
      c.arc(x, z, Math.max(r / 420, 1), 0, 2 * Math.PI)
      c.fill()
    }
  }
  if (show.mains)
    for (const m of data.mains) {
      const line = NETWORKS[m.kind]
      c.setLineDash([line.dash / 2, 1.5])
      draw(m.path, line.colour, Math.max(1.1, r / 180), 0.94)
    }
  c.setLineDash([])
  if (show.contours)
    for (const level of contourPaths(data, r, s).levels) {
      for (const line of level.lines)
        draw(line, ink.contour, ((level.index ? 1.9 : 1) * r) / 620, level.index ? 0.85 : 0.58)
    }
  if (show.grid)
    for (let i = -Math.floor(r / s.gridStep); i <= Math.floor(r / s.gridStep); i++) {
      const d = i * s.gridStep
      draw(
        [
          [-r, d],
          [r, d],
        ],
        ink.ring,
        r / 700,
        0.46,
      )
      draw(
        [
          [d, -r],
          [d, r],
        ],
        ink.ring,
        r / 700,
        0.46,
      )
    }
  if (s.feather > 0) {
    const stops = (fade: CanvasGradient) => {
      fade.addColorStop(0, ink.paper + '00')
      fade.addColorStop(1, ink.paper + 'ef')
      c.fillStyle = fade
      c.globalAlpha = 1
      c.fillRect(-r, -r, 2 * r, 2 * r)
    }
    const a = r * (1 - s.feather)
    if (s.footprint === 'circle') stops(c.createRadialGradient(0, 0, a, 0, 0, r))
    else
      for (const f of [-1, 1]) {
        stops(c.createLinearGradient(a * f, 0, r * f, 0))
        stops(c.createLinearGradient(0, a * f, 0, r * f))
      }
  }
  return c.canvas
}
