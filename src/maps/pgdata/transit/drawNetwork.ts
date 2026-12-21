import {
  STREET_ZOOM,
  layoutLanes,
  mix,
  pathLengths,
  transitScale,
  type Corridor,
  type Pixel,
  type Point,
  type MapMode,
} from '../lib/transitiveBundling'
import { byId, exchangeLetters, stopKind, type Exchange, type Place, type Stop } from './network'
import { intersects, labelSpace, type Box, type ShieldPlacement } from './shields'
import { routeLayer } from './layout'

export interface NetworkView {
  mode: MapMode
  hidden: Set<string>
  focus: string | null
  exchanges: Exchange[]
  stops: Stop[]
  stopMode: 'auto' | 'show' | 'hide'
  selected: Place | null
}
export type Hit = { route: string } | { place: Place }
interface Line {
  id: string
  path: Path2D
  bounds: Box
  points: Pixel[]
  lengths: number[]
  length: number
}
const inside = (p: Pixel, box: Box, padding = 0) =>
  Math.abs(p.x - box.x) <= box.w / 2 + padding && Math.abs(p.y - box.y) <= box.h / 2 + padding

function roundedPath(points: Pixel[], radius: number) {
  const path = new Path2D()
  const first = points[0],
    last = points[points.length - 1]
  let left = Math.min(first.x, last.x),
    right = Math.max(first.x, last.x),
    top = Math.min(first.y, last.y),
    bottom = Math.max(first.y, last.y)
  path.moveTo(first.x, first.y)
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i],
      a = points[i - 1],
      b = points[i + 1]
    left = Math.min(left, p.x)
    right = Math.max(right, p.x)
    top = Math.min(top, p.y)
    bottom = Math.max(bottom, p.y)
    const from = mix(p, a, Math.min(0.5, radius / (Math.hypot(a.x - p.x, a.y - p.y) || 1)))
    const to = mix(p, b, Math.min(0.5, radius / (Math.hypot(b.x - p.x, b.y - p.y) || 1)))
    path.lineTo(from.x, from.y)
    path.quadraticCurveTo(p.x, p.y, to.x, to.y)
  }
  path.lineTo(last.x, last.y)
  return { path, bounds: { x: (left + right) / 2, y: (top + bottom) / 2, w: right - left, h: bottom - top } }
}

// Rendering and picking share the same projected paths, even halfway through
// a zoom or after a route is hidden. No per-stop DOM markers or map sources.
export function drawNetwork(
  ctx: CanvasRenderingContext2D,
  project: (point: Point) => Pixel,
  viewport: { width: number; height: number; zoom: number; dark: boolean; ratio: number },
  corridors: Corridor[],
  view: NetworkView,
  placement?: ShieldPlacement,
) {
  const { width, height, zoom, dark, ratio } = viewport
  const { focus, hidden, mode, selected } = view
  const scale = transitScale(zoom, mode)
  const paper = dark ? '#141b24' : '#ffffff'
  const ink = dark ? '#ffffff' : '#162030'
  const lines: Line[] = []
  const targets: { box: Box; hit: Hit }[] = []
  const mobile = width < 640
  const reserved: Box[] = [
    { x: width / 2, y: mobile ? 84 : 28, w: 250, h: focus ? 150 : 56 },
    { x: width - 25, y: 106, w: 50, h: 212 },
    { x: mobile ? width / 2 : 45, y: 24, w: mobile ? width : 90, h: 48 },
    { x: width / 2, y: height - (mobile ? 67 : 22), w: width, h: mobile ? 134 : 44 },
    { x: 16, y: height / 2, w: 32, h: 72 },
    { x: 58, y: height - 36, w: 116, h: 72 },
  ]
  const fits = (box: Box, gap: number) =>
    box.x > box.w / 2 + 4 &&
    box.y > box.h / 2 + 4 &&
    box.x < width - box.w / 2 - 4 &&
    box.y < height - box.h / 2 - 4 &&
    !reserved.some((b) => intersects(b, box, gap))
  const onScreen = (p: Pixel) => p.x >= -15 && p.x <= width + 15 && p.y >= -15 && p.y <= height + 15
  const target = (box: Box, hit: Hit) => {
    targets.push({ box, hit })
    reserved.push(box)
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  // A short turnback can otherwise look like a broken line. In the
  // diagram, cap it with the actual nearby stop, if the feed confirms
  // every terminating service. The stop remains selectable.
  const termini = new Map<Stop, Pixel>()
  const terminus = ([x, y]: Point, ids: string[], center: Pixel) => {
    if (!onScreen(center)) return
    let nearest: Stop | undefined
    let distance = 40
    for (const stop of view.stops) {
      const d = Math.hypot((stop.longitude - x) * 65400, (stop.latitude - y) * 111320)
      if (d < distance && ids.every((id) => stop.routes.includes(id))) {
        nearest = stop
        distance = d
      }
    }
    if (nearest) termini.set(nearest, center)
  }
  const transfers = new Map<string, Box>()
  const station = (name: string, p: Pixel, edge: Pixel) => {
    const box = transfers.get(name) ?? { ...p, w: 0, h: 0 }
    box.w = Math.max(box.w, 2 * Math.abs(p.x - edge.x) + scale.width + 2)
    box.h = Math.max(box.h, 2 * Math.abs(p.y - edge.y) + scale.width + 2)
    transfers.set(name, box)
  }
  for (const { id, points } of layoutLanes(
    corridors,
    project,
    scale.street,
    scale.spacing,
    hidden,
    width,
    height,
    station,
    view.stopMode === 'auto' && scale.street < 1 && zoom >= 10 ? terminus : undefined,
  )) {
    const lengths = pathLengths(points)
    lines.push({
      id,
      points,
      lengths,
      length: lengths[lengths.length - 1],
      ...roundedPath(points, 8 - 5 * scale.street),
    })
  }
  // All casings below all colours. Drawing a casing for each line in turn
  // would erase its neighbour. Keep muted lines below the selected route.
  // Keep the whole service in the same layer at both sides of every
  // junction. Drawing in graph order could put half of a stroke under
  // another colour and its continuation above it.
  const paint = (id: string) => routeLayer(id, focus)
  lines.sort((a, b) => paint(b.id) - paint(a.id))
  // Overlap antialiased edges by one device pixel at most. Protect
  // narrow lanes at city scale when both neighbours paint above them.
  const bleed = Math.min(1 / ratio, scale.width / 3)
  const strokeWidth = (id: string, halo = false) => scale.width + (id === focus ? 1.6 : 0) + (halo ? 2.5 : bleed)
  for (const halo of [true, false]) {
    for (const line of lines) {
      const muted = focus && line.id !== focus
      const color = byId.get(line.id)!.color
      ctx.strokeStyle = halo ? (dark ? '#f8fafc55' : paper) : muted ? (dark ? '#455261' : '#c7d0d6') : color
      ctx.lineWidth = strokeWidth(line.id, halo)
      ctx.stroke(line.path)
    }
  }

  const labels = labelSpace(lines, width, height, scale.width + (focus ? 1.6 : 0))
  if (selected) reserved.push({ ...project([selected.longitude, selected.latitude]), w: 20, h: 20 })

  function dot(p: Pixel, radius: number, stroke: string, border: number) {
    ctx.beginPath()
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2)
    ctx.fillStyle = paper
    ctx.fill()
    ctx.lineWidth = border
    ctx.strokeStyle = stroke
    ctx.stroke()
  }
  const showStops = view.stopMode === 'show' || (scale.stops && view.stopMode === 'auto')
  const groupBays = mode === 'diagram' || zoom < STREET_ZOOM || !showStops
  const isVisible = (place: Place) => {
    if (focus) return place.routes.includes(focus)
    return !hidden.size || place.routes.some((id) => !hidden.has(id))
  }
  const size = zoom < 11.5 ? 12 : 17
  const hubs = new Map<Exchange, Box>()
  if (groupBays) {
    // Fitting regional route 161 can put four exchanges within a dozen
    // pixels of one another. Keep distinct, selectable markers as they fit.
    const ordered = [...view.exchanges].sort((a, b) => Number(b === selected) - Number(a === selected))
    for (const place of ordered) {
      if (!isVisible(place)) continue
      const extent = transfers.get(place.name)
      const p = extent ?? project([place.longitude, place.latitude])
      if (!onScreen(p)) continue
      const box = { ...p, w: Math.max(size, extent?.w ?? 0), h: Math.max(size, extent?.h ?? 0) }
      if (![...hubs.values()].some((b) => intersects(box, b, 5))) hubs.set(place, box)
    }
  }
  const markers = [...hubs.values()]
  const stopLabels: { place: Stop; p: Pixel }[] = []
  for (const [place, p] of termini) {
    if (place === selected || !isVisible(place)) continue
    const radius = Math.max(3, scale.width)
    const box = { ...p, w: radius * 2 + 2, h: radius * 2 + 2 }
    if (markers.some((b) => intersects(box, b, 3))) continue
    dot(p, radius, ink, 1.6)
    target(box, { place })
  }
  if (showStops) {
    const radius = zoom >= 14 ? 4 : 2.8
    const diameter = zoom >= 14 ? 10 : 8
    for (const place of view.stops) {
      if (place === selected || termini.has(place) || !isVisible(place) || (place.exchange && groupBays)) continue
      const p = project([place.longitude, place.latitude])
      if (!onScreen(p)) continue
      const box = { ...p, w: diameter, h: diameter }
      // At neighbourhood scale hold back crowded or disconnected dots.
      // Explicit stop display and selection always use the actual coordinates.
      if (view.stopMode === 'auto') {
        if (zoom < STREET_ZOOM && (!fits(box, 2) || markers.some((b) => intersects(box, b, 3)))) continue
        if (scale.street < 1 && corridors.length && !labels.onRoute(p, place.routes, radius)) continue
      }
      const color =
        stopKind(place) === 'shelter'
          ? '#0284a7'
          : stopKind(place) === 'accessible'
            ? '#0d9488'
            : dark
              ? '#cbd5e1'
              : '#475569'
      dot(p, radius, color, zoom >= 14 ? 2 : 1.5)
      target(box, { place })
      if (scale.stopNames) stopLabels.push({ place, p })
    }
  }

  function label(p: Pixel, place: Place, text: string, hub: boolean, markerSize = 12, wrap = false): boolean {
    ctx.font = hub ? '700 13px system-ui' : '600 11px system-ui'
    const rows = wrap ? text.split(' ') : [text]
    const w = Math.max(...rows.map((row) => ctx.measureText(row).width)),
      h = (hub ? 17 : 14) * rows.length
    const offset = hub ? markerSize / 2 + 6 : 9
    const candidates = [
      [1, -1],
      [-1, -1],
      [1, 1],
      [-1, 1],
      [0, -1],
      [0, 1],
      [1, 0],
      [-1, 0],
    ]
    // At a busy transfer the nearest row may run across two or three
    // approaches. Also try the open spaces beyond the bend.
    if (hub) {
      for (const side of [1, -1]) {
        candidates.push(
          [side, -1.7],
          [side, 1.7],
          [side * 1.35, -1],
          [side * 1.35, 1],
          [side * 1.35, 0],
          [side * 1.55, -1.7],
        )
      }
    }
    let best: Box | undefined
    for (const [dx, dy] of candidates) {
      const box = { x: p.x + dx * (w / 2 + offset), y: p.y + dy * (h / 2 + offset), w, h }
      if (fits(box, 3) && labels.clear(box)) {
        best = box
        break
      }
    }
    if (!best) return hub && !wrap && text.includes(' ') && label(p, place, text, hub, markerSize, true)
    ctx.strokeStyle = paper
    ctx.lineWidth = 4
    ctx.fillStyle = ink
    for (const [i, row] of rows.entries()) {
      const y = best.y + (i - (rows.length - 1) / 2) * 16
      ctx.strokeText(row, best.x, y)
      ctx.fillText(row, best.x, y)
    }
    target(best, { place })
    return true
  }
  for (const [place, box] of hubs) {
    const { x, y, w, h } = box
    ctx.beginPath()
    ctx.roundRect(x - w / 2, y - h / 2, w, h, Math.min(w, h) / 2)
    ctx.fillStyle = paper
    ctx.fill()
    ctx.strokeStyle = place === selected ? '#0d9488' : ink
    ctx.lineWidth = place === selected ? 3.5 : 2.25
    ctx.stroke()
    if (size >= 17) {
      ctx.font = 'bold 11px system-ui'
      ctx.fillStyle = ink
      ctx.fillText(exchangeLetters[place.name] ?? '', x, y + 0.5)
    }
    target(box, { place })
  }
  for (const [place, box] of hubs) label(box, place, place.name, true, Math.max(box.w, box.h))

  ctx.font = 'bold 12px system-ui'
  const measure = (id: string) => Math.max(21, ctx.measureText(id).width + 9)
  const shields = labels.shields(focus, measure, fits, placement)
  for (const { id, box } of shields) {
    const route = byId.get(id)!
    const { x, y, w, h } = box
    ctx.beginPath()
    ctx.roundRect(x - w / 2, y - h / 2, w, h, 5)
    ctx.lineWidth = 3
    ctx.strokeStyle = paper
    ctx.stroke()
    ctx.fillStyle = route.color
    ctx.fill()
    ctx.fillStyle = route.ink
    ctx.fillText(id, x, y + 0.5)
    target(box, { route: id })
  }
  // Opposite platforms often have the same name. Show both dots but
  // label the pair once when they are within the same text footprint.
  const named = new Map<string, Pixel>()
  for (const { place, p } of stopLabels) {
    const last = named.get(place.name)
    if (last && Math.hypot(last.x - p.x, last.y - p.y) < 135) continue
    if (label(p, place, place.name, false)) named.set(place.name, p)
  }
  if (selected && !('stops' in selected && hubs.has(selected))) {
    const p = project([selected.longitude, selected.latitude])
    dot(p, 8, '#0d9488', 4)
    target({ ...p, w: 20, h: 20 }, { place: selected })
  }

  function pick(p: Pixel, touch = false): Hit | null {
    // A browser can round a click down to the corner of a device pixel.
    // Test its centre using the same width and stacking order as the paint.
    const x = Math.floor(p.x * ratio) + 0.5
    const y = Math.floor(p.y * ratio) + 0.5
    // Check the actual labels and strokes first. A number's touch padding
    // must never steal a tap directly on an adjacent service.
    for (const padding of [0, touch ? 6 : 2]) {
      for (let i = targets.length - 1; i >= 0; i--) if (inside(p, targets[i].box, padding)) return targets[i].hit
      for (let i = lines.length - 1; i >= 0; i--) {
        // The rounded path stays inside its control points' bounds.
        // Avoid asking the canvas to stroke-test every route on hover.
        const lineWidth = padding ? (touch ? 20 : 10) : strokeWidth(lines[i].id)
        if (!inside(p, lines[i].bounds, lineWidth / 2 + 1 / ratio)) continue
        ctx.lineWidth = lineWidth
        if (ctx.isPointInStroke(lines[i].path, x, y)) return { route: lines[i].id }
      }
    }
    return null
  }
  return { pick, shields }
}
