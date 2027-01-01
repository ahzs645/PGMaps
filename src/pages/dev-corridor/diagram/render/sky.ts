import { resolved } from '../materials'
import type { XY } from '../../city/sceneData'
import { distanceText, months, type Project, type Item } from '../model'
import { bearingName, clockText, degrees, pathsFor, referenceDays, skyPoint, type SunSample, type Sun } from '../sun'

export type Point3 = [number, number, number]
export type Projector = (point: Point3) => XY
export function parallels(p: Project) {
  return [
    ...referenceDays(p.clock.date, p.style).map(({ day, colour }) => ({
      segments: pathsFor(p.site, { ...p.clock, date: day }),
      colour,
      label: months[+day.slice(5, 7) - 1],
      primary: false,
    })),
    { segments: pathsFor(p.site, p.clock), colour: p.style.ink.path, label: '', primary: true },
  ]
}
export type Arcs = ReturnType<typeof parallels>
export const polar = (r: number, angle: number, y = 0): Point3 => [
  Math.sin(angle * degrees) * r,
  y,
  -Math.cos(angle * degrees) * r,
]
export const arcPoint = (p: Project, sample: SunSample): Point3 => {
  const [x, y, z] = skyPoint(sample, p.radius * p.style.sunScale * p.style.scale)
  return [x, y + p.style.elevation, z]
}
/** Keep one world-space construction for the viewport, presentation sheets and CAD/model exports. */
export function domePaths(p: Project) {
  const radius = p.radius * p.style.sunScale * p.style.scale
  return Array.from({ length: 6 }, (_, i) =>
    Array.from({ length: 90 }, (_, j) => {
      const angle = (j * Math.PI) / 89
      return polar(radius * Math.cos(angle), i * 30, p.style.elevation + radius * Math.sin(angle))
    }),
  )
}
export function windArrows(p: Project, wind: Project['wind']['primary']) {
  const { radius: r, style: s } = p
  const a = wind.bearing * degrees
  const dx = Math.sin(a),
    dz = -Math.cos(a)
  // Meteorological bearings specify the source. The arrow heads point downwind.
  const length = r * Math.min(0.85, 0.32 + wind.speed * 0.061) * s.windScale * s.scale
  function at(t: number, offset = 0): Point3 {
    const d = r * 1.14 - t * length
    const v = r * (offset + 0.028 * Math.sin(t * Math.PI * 2)) * s.windScale
    return [dx * d - dz * v, s.elevation + r * (0.12 + 0.04 * Math.cos(t * Math.PI)), dz * d + dx * v]
  }
  const bands = [-1, 0, 1].map((band) => {
    const v = band * 0.072
    const ahead = 1 - Math.abs(band) * 0.12
    const half = band === 0 ? 0.014 : 0.01
    const edge = (sign: number) =>
      Array.from({ length: 22 }, (_, j) => {
        const t = j / 21
        return at(t * ahead * 0.81, v + sign * half * (0.15 + t * 0.85))
      })
    const path = [
      ...edge(1),
      at(ahead * 0.81, v + half * 2.6),
      at(ahead, v),
      at(ahead * 0.81, v - half * 2.6),
      ...edge(-1).reverse(),
    ]
    return { band, path, marker: (t: number) => at(t * ahead, v) }
  })
  return { bands, at, length }
}
export function isDark(hex: string) {
  return (
    parseInt(hex.slice(1, 3), 16) * 0.299 +
      parseInt(hex.slice(3, 5), 16) * 0.587 +
      parseInt(hex.slice(5, 7), 16) * 0.114 <
    142
  )
}

export type CanvasFrame = {
  c: CanvasRenderingContext2D
  width: number
  height: number
  p: Project
  project: Projector
  sun: Sun
  otherSuns?: Sun[]
  daylight: number
  arcs: Arcs
  elapsed: number
  animate: boolean
  hud: boolean
  units: number
}
const tau = 2 * Math.PI
export function drawSky(frame: CanvasFrame) {
  const { c, width, height, p, project, sun, arcs, animate, elapsed, hud, units } = frame
  const { style: s, radius: r } = p,
    { show, ink } = s
  const font = s.text * units
  const y = s.elevation
  const projected = (d: number, a: number) => project(polar(d, a, y))
  const dark = isDark(ink.paper)
  const halo = ink.paper
  const dot = (at: XY, size: number, fill: string, edge?: string) => {
    c.beginPath()
    c.arc(...at, size * units, 0, tau)
    c.fillStyle = fill
    c.fill()
    if (edge) {
      c.lineWidth = 1.3 * units
      c.strokeStyle = edge
      c.stroke()
    }
  }
  function line(points: XY[], colour: string, weight = 1, dash = 0, close = false) {
    c.beginPath()
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
    if (close) c.closePath()
    c.strokeStyle = colour
    c.lineWidth = weight * units
    c.setLineDash(dash ? [dash * units, dash * units] : [])
    c.stroke()
    c.setLineDash([])
  }
  const labels: { text: string; at: XY; size: number; colour: string; bold: number }[] = []
  const marks: { x: number; y: number; w: number; h: number }[] = []
  function label(text: string, at: XY, size = 11, colour = ink.text, bold = 550) {
    labels.push({ text, at, size, colour, bold })
  }
  // The sun and clock get first choice. Try a small vertical shift for lower-priority labels.
  function paintLabels() {
    for (const {
      text,
      at: [x, y],
      size,
      colour,
      bold,
    } of labels.sort((a, b) => b.bold - a.bold)) {
      c.font = bold + ' ' + size * font + 'px Inter, system-ui, sans-serif'
      const w = c.measureText(text).width / 2 + 2 * font
      const h = (size / 2 + 1.5) * font
      if (x < w || x > width - w) continue
      const pos = [y, y - 2 * h, y + 2 * h].find(
        (cy) =>
          cy >= h &&
          cy <= height - h &&
          !marks.some((r) => Math.abs(x - r.x) < w + r.w && Math.abs(cy - r.y) < h + r.h),
      )
      if (pos === undefined) continue
      marks.push({ x, y: pos, w, h })
      c.lineWidth = 3 * font
      c.strokeStyle = halo + 'e6'
      c.strokeText(text, x, pos)
      c.fillStyle = colour
      c.fillText(text, x, pos)
    }
  }
  function ring(d: number, colour: string, weight: number, dash = 0) {
    line(
      Array.from({ length: 181 }, (_, i) => projected(d, i * 2)),
      colour,
      weight,
      dash,
    )
  }
  function pad(text: string, [x, y]: XY, colour: string) {
    c.font = '600 ' + 11 * font + 'px Inter, system-ui, sans-serif'
    const w = c.measureText(text).width + 16 * font
    marks.push({ x, y, w: w / 2 + 2 * font, h: 12 * font })
    c.fillStyle = colour
    c.beginPath()
    c.roundRect(x - w / 2, y - 10 * font, w, 20 * font, 5 * font)
    c.fill()
    c.fillStyle = isDark(colour) ? '#ffffff' : '#1c2430'
    c.fillText(text, x, y)
  }

  c.save()
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  if (show.rings) {
    for (let i = 1; i <= s.rings; i++) {
      const d = (r * i) / s.rings
      ring(d, ink.ring + 'ae', 0.9, s.ringDash)
      if (show.labels && (width / units > 560 || i % 2 === 0))
        label(distanceText(d, p.units), projected(d, 316), 10, ink.text, 500)
    }
  }
  if (show.compass) {
    ring(r * 1.04, ink.compass + 'ca', s.compassLine)
    ring(r * 1.062, ink.compass + '66', s.compassLine * 0.65)
    for (let a = 0; a < 360; a += 3) {
      const major = a % 15 === 0
      line(
        [projected(r * 1.04, a), projected(r * (major ? 1.073 : 1.055), a)],
        ink.compass + (major ? 'ed' : '99'),
        (major ? 1.15 : 0.65) * s.compassLine,
      )
      if (a % 90 === 0) {
        if (!a) {
          const tri = [projected(r * 1.089, 0), projected(r * 1.038, -1.5), projected(r * 1.038, 1.5)]
          line(tri, ink.sun, 1, 0, true)
          c.fillStyle = ink.sun
          c.fill()
        }
        label(bearingName(a), projected(r * 1.14, a), 14, !a ? ink.sun : ink.compass, 750)
      } else if (show.labels && width / units > 650 && a % 45 === 0)
        label(bearingName(a), projected(r * 1.115, a), 10, ink.compass, 500)
    }
  }
  const centre: Point3 = [0, y, 0]
  if (show.axes) {
    const span = r * 0.34
    for (const [v, colour, name] of [
      [[span, y, 0], ink.sun, 'E'],
      [[0, y + span, 0], ink.tree, 'Up'],
      [[0, y, -span], ink.wind, 'N'],
    ] as const) {
      line([project(centre), project([...v])], colour, 1.5)
      label(name, project([...v]), 10, colour)
    }
  }
  if (show.sun) {
    if (show.dome) {
      // Translucent vertical ribbons follow the solar track down to its horizontal projection.
      for (const arc of arcs)
        if (arc.primary)
          for (const samples of arc.segments) {
            const track = samples.map((v) => arcPoint(p, v))
            const across = track.map(([x, , z]) => project([x, y, z])).reverse()
            const poly = track.map(project).concat(across)
            c.beginPath()
            poly.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
            c.closePath()
            c.fillStyle = ink.sky + (dark ? '29' : '2e')
            c.fill('evenodd')
            line(across, ink.sky + 'ad', 1, 2)
            for (const path of domePaths(p)) line(path.map(project), ink.sky + '4e', 0.7, 3)
          }
    }
    for (const arc of arcs)
      for (const segment of arc.segments) {
        const pts = segment.map((v) => project(arcPoint(p, v)))
        if (arc.primary) line(pts, halo + 'aa', s.line + 1.5, s.dash)
        line(
          pts,
          arc.colour + (arc.primary ? 'ff' : 'bb'),
          arc.primary ? s.line : Math.max(0.9, s.line * 0.64),
          arc.primary ? s.dash : 4,
        )
        if (!arc.primary && show.labels && width / units > 520) {
          const mid = pts[Math.floor(pts.length / 2)]
          label(arc.label, [mid[0], mid[1] - 10 * font], 10, arc.colour)
        }
        if (arc.primary && show.hours)
          segment.forEach((sample, i) => {
            if (sample.minute % 60 !== 0) return
            const [x, y] = pts[i],
              hour = sample.minute / 60
            if (Math.abs(sample.minute - sun.minute) < 24 && sun.altitude >= 0) return
            dot(pts[i], hour % 2 === 0 ? 3.7 : 2.5, ink.hour, halo)
            if (show.labels && hour % (width / units > 560 ? 2 : 4) === 0)
              label(String(hour).padStart(2, '0'), [x, y - 13 * font], 10, ink.text, 620)
          })
      }
  }
  for (const [i, wind] of [p.wind.primary, p.wind.secondary].entries()) {
    if (!show.wind || !wind.enabled || !wind.speed) continue
    const colour = i ? ink.breeze : ink.wind
    const shift = animate ? (((elapsed / 1000) * wind.speed) / 16) % 1 : 0
    const { bands, at } = windArrows(p, wind)
    for (const { path, band, marker } of bands) {
      const points = path.map(project)
      c.beginPath()
      points.forEach(([x, y], j) => (j ? c.lineTo(x, y) : c.moveTo(x, y)))
      c.closePath()
      c.fillStyle = colour + (band === 0 ? 'e5' : 'ad')
      c.fill()
      c.strokeStyle = colour
      c.lineWidth = 0.5 * units
      c.stroke()
      if (animate) dot(project(marker(shift)), 2, halo)
    }
    if (show.labels && width / units > 485) {
      const pos = project(at(0))
      label(
        bearingName(wind.bearing) + ' · ' + Number(wind.speed.toFixed(1)) + ' m/s',
        [pos[0], pos[1] - 14 * font],
        11,
        colour,
        700,
      )
    }
  }
  if (show.sun) {
    for (const sun of frame.otherSuns ?? [frame.sun])
      if (sun.altitude >= 0) {
        const xyz = arcPoint(p, sun)
        const at = project(xyz)
        line([at, project(centre)], ink.path + 'a6', 1, 4)
        if (show.dome) line([at, project([xyz[0], y, xyz[2]])], ink.path + 'bd', 1, 3)
        dot(project(centre), 3.2, ink.path, halo)
        dot(at, 16 * s.sunSize, ink.sun + '23')
        dot(at, 10 * s.sunSize, ink.sun + '63')
        dot(at, 7 * s.sunSize, ink.sun, halo)
        const dotRadius = 9 * s.sunSize * units
        marks.push({ x: at[0], y: at[1], w: dotRadius, h: dotRadius })
        if (show.labels) pad(sun.time, [at[0], at[1] - (23 + 5 * s.sunSize) * font], ink.sun)
      }
  }
  paintLabels()
  if (hud && width / units >= 525 && height / units >= 365) {
    const k = units * s.hudScale
    const rows: [string, string][] = []
    if (show.sun)
      rows.push(
        [ink.path, 'Sun path · ' + frame.daylight.toFixed(1) + ' h daylight'],
        [ink.sun, sun.altitude >= 0 ? 'Sun · ' + Math.round(sun.altitude) + '°' : 'Below horizon'],
      )
    if (show.compass) rows.push([ink.compass, 'Compass · ' + p.north + '° offset'])
    if (show.wind)
      for (const [i, w] of [p.wind.primary, p.wind.secondary].entries()) {
        if (w.enabled)
          rows.push([
            i ? ink.breeze : ink.wind,
            (!i && p.wind.asOf ? 'Model ' : 'Manual ') +
              bearingName(w.bearing) +
              ' · ' +
              Number(w.speed.toFixed(1)) +
              ' m/s',
          ])
      }
    if (p.wind.temperature != null)
      rows.push([
        ink.text,
        p.wind.temperature.toFixed(1) +
          ' °C' +
          (p.wind.humidity == null ? '' : ' · ' + Math.round(p.wind.humidity) + '% RH'),
      ])
    if (show.landUse)
      for (const [use, label] of [
        ['education', 'Education'],
        ['civic', 'Civic'],
        ['health', 'Healthcare'],
        ['utility', 'Utility'],
      ] as const) {
        if (show[use]) rows.push([ink[use], label])
      }
    if (show.buildings)
      for (const edit of Object.values(p.changes)) {
        if (edit.note && edit.colour && !edit.hidden) rows.push([edit.colour, edit.note])
      }
    if (show.objects)
      for (const item of p.items.filter((i) => i.note && p.groups.some((g) => g.visible && g.id === i.group)))
        rows.push([resolved(p, item).colour, item.name])
    const w = 188 * k,
      n = Math.min(rows.length, Math.max(0, Math.floor((height - 180 * units - 49 * k) / (17 * k))))
    const h = (49 + 17 * n) * k
    const x = s.hudCorner.endsWith('right') ? width - w - 68 * units : 20 * units
    const yy = s.hudCorner.startsWith('bottom') ? height - h - 50 * units : 110 * units
    c.fillStyle = ink.paper + 'e6'
    c.strokeStyle = ink.ring + '69'
    c.lineWidth = units
    c.beginPath()
    c.roundRect(x, yy, w, h, 8 * k)
    c.fill()
    c.stroke()
    c.textAlign = 'left'
    c.font = '600 ' + 11 * k + 'px system-ui'
    c.fillStyle = ink.text
    c.fillText(p.site.name, x + 12 * k, yy + 15 * k, w - 22 * k)
    c.font = '500 ' + 10.5 * k + 'px system-ui'
    c.fillText(p.clock.date + '   ·   ' + clockText(sun.minute), x + 12 * k, yy + 31 * k, w - 22 * k)
    rows.slice(0, n).forEach(([colour, text], i) => {
      const y = yy + (50 + i * 17) * k
      dot([x + 16 * k, y], 3.4 * s.hudScale, colour)
      c.fillStyle = ink.text
      c.fillText(text, x + 27 * k, y, w - 39 * k)
    })
  }
  c.restore()
}

export function drawCaption(
  c: CanvasRenderingContext2D,
  item: Item,
  [x, y]: XY,
  style: Project['style'],
  units: number,
) {
  const k = units * style.text
  c.save()
  c.translate(x, y)
  c.scale(k, k)
  c.globalAlpha = item.opacity
  c.font = '600 11px system-ui'
  c.textBaseline = 'middle'
  const width = Math.min(c.measureText(item.name).width, 225)
  c.beginPath()
  c.roundRect(-width / 2 - 13, -29, width + 26, 21, 4)
  c.fillStyle = style.ink.paper + 'f2'
  c.fill()
  c.strokeStyle = style.ink.text + '4d'
  c.lineWidth = 0.8
  c.stroke()
  c.beginPath()
  c.arc(-width / 2 - 5, -18.5, 3, 0, Math.PI * 2)
  c.fillStyle = item.colour
  c.fill()
  c.textAlign = 'left'
  c.fillStyle = style.ink.text
  c.fillText(item.name, -width / 2 + 3, -18, 225)
  c.restore()
}
export function drawNote(
  c: CanvasRenderingContext2D,
  item: Item,
  [x, y]: XY,
  scale: number,
  background: string,
  units = 1,
) {
  const size = Math.max(9 * units, Math.min(64 * units, scale))
  c.save()
  c.translate(x, y)
  c.rotate(item.facing ? 0 : item.angle * degrees)
  c.textBaseline = 'bottom'
  c.textAlign = 'center'
  c.font = '600 ' + size + 'px system-ui'
  c.lineWidth = 3 * units
  c.strokeStyle = background + 'e6'
  c.strokeText(item.name, 0, -4 * units)
  c.fillStyle = item.colour
  c.fillText(item.name, 0, -4 * units)
  c.restore()
}
