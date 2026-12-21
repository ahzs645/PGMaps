import { settlementArt } from './settlementArt'
import { parcelGrid } from './fields'
import { riverBanks } from './rivers'
import { dottedRoad } from './roads'
import { wasteLayer } from './waste'
import { zoomOpacity } from './surveyText'
import { contourGaps, shoreline } from './shore'
import { vegetation } from './vegetation'
import { paperLayer } from './paper'
import {
  clamp,
  type Place,
  type Area,
  type Box,
  type Line,
  type Point,
  type Label,
  type Plate,
  type Overview,
  type View,
} from './model'

type Brush = OffscreenCanvasRenderingContext2D
export const darkMode = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches
export let ink = darkMode ? '#e0ceb3' : '#1f0b00'
export let paper = darkMode ? '#241f1b' : '#e1b66f'
export let vermilion = darkMode ? '#e29371' : '#a9321a'
export function setDarkInk() {
  ink = '#e0ceb3'
  paper = '#241f1b'
  vermilion = '#e29371'
}
function trace(points: Point[], closed = false) {
  const path = new Path2D()
  for (const [x, y] of points) path.lineTo(x, y)
  if (closed) path.closePath()
  return path
}
function bounds(points: Point[]): Box {
  return points.reduce<Box>(
    ([l, t, r, b], [x, y]) => [Math.min(x, l), Math.min(y, t), Math.max(x, r), Math.max(y, b)],
    [Infinity, Infinity, -Infinity, -Infinity],
  )
}
function intersects(a: Box, b: Box) {
  return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
}

// A small vocabulary of pen strokes. Place marks on a stable sheet grid so a
// drag never re-seeds a wood or changes where a hill is.
const marks: Record<string, string> = {
  hills: 'M-11 5C-6 -6 -2 -7 1 -7Q5 -7 10 3Q4 -4 0 -4L4 2L-1 -4Q-6 -4 -11 5Z',
  downs: 'M-12 2Q-8 3 -4 -1Q0 -5 6 0L12 2M1 -2L3 1M4 -1L6 2',
  grass: 'M-4 -1L0 2L3 -3M0 1L-1 -4',
  scrub: 'M-6 2L-4 -1L-1 1L1 -3L4 1L6 -1',
  webs: 'M-5 -6L4 5M6 -5L-6 6M-5 0L0 -5L5 0L0 5Z',
}
function stamps() {
  return Object.fromEntries(
    Object.entries(marks).map(([name, path]) => {
      const tile = new OffscreenCanvas(1, 1)
      tile.width = tile.height = 84
      const c = tile.getContext('2d')!
      c.translate(42, 42)
      c.scale(3, 3)
      c.lineJoin = c.lineCap = 'round'
      c.strokeStyle = ink
      const mark = new Path2D(path)
      c.fillStyle = name === 'hills' ? ink : paper
      if (name === 'hills') c.fill(mark)
      c.lineWidth = name === 'downs' ? 0.7 : 1.1
      c.stroke(mark)
      return [name, tile]
    }),
  )
}
// A row of the prepared sheet holds the same survey marks engraved at a
// different level of detail. Keep the base of each peak on the sheet.
function drawPeak(
  c: Brush,
  atlas: ImageBitmap,
  ratios: number[],
  x: number,
  y: number,
  z: number,
  spacing: number,
  seed: number,
) {
  const row = z < 3 ? 0 : z < 8 ? 1 : z < 20 ? 2 : 3
  const id = (seed >>> 0) % ratios.length
  const tile = atlas.width / 9
  const size = spacing * (1.18 + ((seed >>> 11) & 255) / 210) * (z < 3 ? 1.1 : z < 8 ? 1 : z < 20 ? 0.88 : 1.08)
  const span = (size * 4) / 3
  c.drawImage(
    atlas,
    (id % 9) * tile,
    (3 * row + Math.floor(id / 9)) * tile,
    tile,
    tile,
    x - span / 2,
    y - (span + size * ratios[id]) / 2,
    span,
    span,
  )
}

// Index polygon edges by latitude band once. Each sample then visits only
// the few edges that can cross its horizontal ray.
function insideArea(poly: Point[]) {
  const rows = new Map<number, [Point, Point][]>()
  for (const [i, a] of poly.entries()) {
    const b = poly[(i + 1) % poly.length]
    for (let y = Math.floor(Math.min(a[1], b[1]) / 4); y <= Math.floor(Math.max(a[1], b[1]) / 4); y++) {
      let row = rows.get(y)
      if (!row) rows.set(y, (row = []))
      row.push([a, b])
    }
  }
  return (x: number, y: number) => {
    const edges = rows.get(Math.floor(y / 4))
    if (!edges) return false
    let winding = 0
    for (const [a, b] of edges) {
      if (a[1] > y === b[1] > y) continue
      const cross = a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1])
      if (cross > x) winding += a[1] < b[1] ? 1 : -1
    }
    return winding !== 0
  }
}

function scatter(
  c: Brush,
  area: Area,
  box: Box,
  crop: Box,
  z: number,
  tile: OffscreenCanvas,
  inside: (x: number, y: number) => boolean,
  atlas: ImageBitmap,
  ratios: number[],
  woods: ImageBitmap,
) {
  const base = area.type === 'downs' ? 36 : 22
  const level = 2 ** Math.round(Math.log2(z))
  const peaks = area.type === 'mountains'
  const wood = area.type === 'forest'
  const density = Math.max(0.15, area.density ?? 1)
  // Use stable sheet spacing within each level. A denser tile replaces a
  // coarser one as individual trees or summits become distinguishable.
  const peakSpacing = z < 3 ? 9.8 : z < 8 ? 7.5 : z < 20 ? 4.95 : z < 50 ? 2.65 : 1.65
  const treeSpacing =
    z < 2.5
      ? 4.35
      : z < 5
        ? 2.95
        : z < 10
          ? 1.93
          : z < 20
            ? area.wood === 0
              ? 1.04
              : 1.49
            : z < 40
              ? 0.89
              : z < 72
                ? 0.53
                : 0.32
  const spacing = peaks
    ? peakSpacing / Math.sqrt(density)
    : wood
      ? treeSpacing / Math.sqrt(density)
      : (base / level / density) * (area.type === 'downs' ? 1.35 : area.type === 'hills' ? 1.29 : 1)
  const left = Math.max(box[0], crop[0]),
    right = Math.min(box[2], crop[2])
  const top = Math.max(box[1], crop[1]),
    bottom = Math.min(box[3], crop[3])
  c.save()
  const marks: [number, number, number][] = []
  for (let j = Math.floor(top / spacing); j <= bottom / spacing; j++) {
    for (let i = Math.floor(left / spacing); i <= right / spacing; i++) {
      const seed = Math.imul(i, 2654435761) ^ Math.imul(j, 1597334677)
      const x = (i + 0.5 + 0.85 * ((seed & 255) / 256 - 0.5)) * spacing,
        y = (j + 0.5 + 0.85 * (((seed >>> 9) & 255) / 256 - 0.5)) * spacing
      if (peaks) {
        const dx = (x - 1012.7) / 7,
          dy = (y - 273) / 3.6
        if (dx * dx + dy * dy < 1 || (Math.abs(x - 1016) < 18 && Math.abs(y - 282.5) < 2.8)) continue
      }
      if (inside(x, y)) marks.push([x, y, seed])
    }
  }
  if (peaks || wood) marks.sort((a, b) => a[1] - b[1])
  for (const [x, y, seed] of marks) {
    if (peaks) {
      drawPeak(c, atlas, ratios, x, y, z, peakSpacing, seed)
      continue
    }
    if (wood) {
      // The inner canopy and the exposed edge have different silhouettes.
      // Sample in sheet coordinates so panning never changes the edge.
      const kind = area.wood ?? 4
      const d = spacing * (kind === 4 ? 3.2 : 1.75)
      const inner = density >= 0.6 && inside(x - d, y) && inside(x + d, y) && inside(x, y - d) && inside(x, y + d)
      if (kind === 4 && ((seed >>> 22) & 1023) / 1024 > (inner ? 0.92 * 0.9 : 0.92)) continue
      const tile = woods.width / 16
      const row = 4 * kind + (z < 1.43 ? 0 : 2) + Number(inner)
      const size =
        treeSpacing *
        (kind === 0 ? 3.02 : kind === 2 ? 2.38 : kind === 3 ? 2.85 : 2.62) *
        (0.87 + (0.26 * ((seed >>> 14) & 255)) / 255)
      c.drawImage(woods, ((seed >>> 6) & 15) * tile, row * tile, tile, tile, x - size / 2, y - size / 2, size, size)
      continue
    }
    const size = (base * (1.42 + 0.32 * Math.sin(x * 24 + y * 13))) / Math.sqrt(level * z)
    c.drawImage(tile, x - size / 2, y - size / 2, size, size)
  }
  c.restore()
}

// Level artwork is anchored to the survey extent. Interpolate only around
// level changes and hand back to the individual stamps beyond the last level.
function plateWeight({ levels }: Plate, z: number) {
  const last = levels[levels.length - 1].z
  return clamp((last * 1.82 - z) / (last * 0.33))
}

function plateLevel(c: Brush, source: ImageBitmap, plate: Plate, z: number, alpha: number) {
  const { levels, bounds } = plate
  const opacity = plateWeight(plate, z)
  if (!opacity) return 0
  let remaining = 1
  for (let i = 0; i < levels.length; i++) {
    const level = levels[i],
      next = levels[i + 1]
    const blend = next ? clamp((z / Math.sqrt(next.z * level.z) - 0.95) * 10) : 0
    if (remaining > blend) {
      c.globalAlpha = alpha * opacity * (remaining - blend) * 0.87
      c.drawImage(source, ...level.rect, ...bounds)
    }
    if (!blend) break
    remaining = blend
  }
  c.globalAlpha = 1
  return opacity
}

function webbing(c: Brush, webs: NonNullable<Area['webs']>, z: number) {
  c.save()
  c.fillStyle = paper
  c.strokeStyle = ink
  c.lineWidth = 0.7 / z
  for (const [x, y, r, count, rotation] of webs) {
    const light = c.createRadialGradient(x, y, 0, x, y, r * 1.25)
    light.addColorStop(0, paper + 'dd')
    light.addColorStop(0.7, paper + 'bb')
    light.addColorStop(1, paper + '00')
    c.fillStyle = light
    c.fillRect(x - 1.25 * r, y - 1.25 * r, 2.5 * r, 2.5 * r)
    const ends = Array.from({ length: count }, (_, j) => {
      const angle = rotation + (Math.PI * 2 * j) / count + 0.18 * Math.sin(7 * rotation + 2.3 * j)
      const length = r * (0.88 + 0.12 * Math.sin(5 * rotation + 1.7 * j))
      return [Math.cos(angle) * length, Math.sin(angle) * length]
    })
    c.beginPath()
    for (const [dx, dy] of ends) {
      c.moveTo(x, y)
      c.lineTo(x + dx, y + dy)
    }
    c.stroke()
    c.beginPath()
    for (let ring = 1; ring <= 4; ring++) {
      const k = ring / 4.4
      c.moveTo(x + ends[0][0] * k, y + ends[0][1] * k)
      ends.forEach(([ax, ay], i) => {
        const [bx, by] = ends[(i + 1) % count]
        c.quadraticCurveTo(x + 0.41 * (ax + bx) * k, y + 0.41 * (ay + by) * k, x + bx * k, y + by * k)
      })
    }
    c.lineWidth = 1.1 / z
    c.setLineDash([0.15 / z, 2.5 / z])
    c.stroke()
    c.setLineDash([])
    c.lineWidth = 0.7 / z
  }
  c.restore()
}

export type TerrainSource = {
  plates: ImageBitmap
  seas: (Label | Place)[]
  overview: ImageBitmap
  survey: Overview
  background: ImageBitmap
  features: (Line | Area)[]
  atlas: ImageBitmap
  ratios: number[]
  woods: ImageBitmap
  dark: boolean
}
export function terrain({
  overview,
  plates,
  seas,
  survey,
  background,
  features,
  atlas,
  ratios,
  woods,
  dark,
}: TerrainSource) {
  const marks = new OffscreenCanvas(1, 1),
    brush = marks.getContext('2d')!
  const plain = new OffscreenCanvas(1, 1)
  const page = plain.getContext('2d', { alpha: false })!
  const grade = 'invert(1) grayscale(1) contrast(1.66) brightness(0.76) sepia(0.5)'
  const coast = shoreline(features)
  const rivers = riverBanks(features)
  const waste = wasteLayer(
    features.filter((item): item is Area => item.kind === 'area' && item.type === 'waste' && !item.hidden),
  )
  const bands = survey.bands.map((b) => ({ ...b, path: new Path2D(b.path) })),
    drawPaper = paperLayer(background),
    tiles = stamps()
  const clearings = features.flatMap((item) =>
    item.kind === 'area' && item.type === 'clearing' ? [insideArea(item.poly)] : [],
  )
  const layers = features.map((item) => {
    const points = item.kind === 'area' ? item.poly : item.pts
    const box = bounds(points)
    const inside = item.kind === 'area' ? insideArea(points) : undefined
    return {
      item,
      path: trace(points, item.kind === 'area'),
      box,
      inside,
      field:
        item.kind === 'area' && item.type === 'fields' && inside ? parcelGrid(item, box, inside, clearings) : undefined,
    }
  })
  return (c: Brush, v: View) => {
    const {
      at: [x, y],
      scale: z,
      width: w,
      height: h,
    } = v
    const dx = (w / 2 + 40) / z + 4,
      dy = (h / 2 + 40) / z + 4
    const crop: Box = [x - dx, y - dy, x + dx, y + dy]
    c.save()
    c.translate(w / 2 - x * z, h / 2 - y * z)
    c.scale(z, z)
    drawPaper(c, v)
    // Keep the unprinted paper at exactly the same world origin, resolution
    // and grain phase. Names can then reveal it without repainting terrain.
    if (plain.width !== c.canvas.width || plain.height !== c.canvas.height) {
      plain.width = c.canvas.width
      plain.height = c.canvas.height
    }
    if (dark) page.filter = grade
    page.drawImage(c.canvas, 0, 0)
    const blank = plain.transferToImageBitmap()
    // Blend the distant forest and relief into individual survey symbols.
    // Keep water, roads and annotations independent of the relief resolution.
    const detail = clamp((z - 1.05) / 0.65)
    // Under the dark grade, antialiased ink thickens as small marks merge.
    const strength = dark ? 0.76 + 0.16 * clamp((z - 0.55) / 0.42) + 0.08 * detail : 1
    // The source removes a corridor from the illustration before drawing
    // dotted roads and waterways. Leave the original paper visible in it.
    if (marks.width !== c.canvas.width || marks.height !== c.canvas.height) {
      marks.width = c.canvas.width
      marks.height = c.canvas.height
    } else {
      brush.resetTransform()
      brush.clearRect(0, 0, marks.width, marks.height)
    }
    brush.setTransform(c.getTransform())
    brush.save()
    brush.lineCap = 'round'
    brush.lineJoin = 'round'
    if (detail < 1) {
      brush.globalAlpha = (1 - detail) * (dark ? 0.86 : 0.96)
      brush.imageSmoothingQuality = 'medium'
      brush.drawImage(overview, ...survey.bounds)
      brush.imageSmoothingQuality = 'low'
      brush.globalAlpha = 1
    }
    if (detail > 0) {
      waste(brush, crop, z, ink)
      const covered = new Map<string, number>()
      // Paint mixed woodland first. The opaque silhouettes in the
      // relief plates then clear the trees beneath the mountains.
      brush.imageSmoothingQuality = 'medium'
      const woodWeight = clamp((19 - z) / 3)
      for (const { item, box } of layers) {
        if (item.kind !== 'area' || item.type !== 'forest' || !item.samples || !intersects(box, crop)) continue
        // A single plate at Rhûn already contains both woods and peaks.
        // Only paint its individual trees as that plate recedes.
        const plate = survey.plates.find((p) => p.ids.includes(item.id))
        const weight = (item.openWood || item.forestGrid ? 1 : woodWeight) * (plate ? 1 - plateWeight(plate, z) : 1)
        if (weight) vegetation(brush, item, woods, crop, z, detail * weight)
        covered.set(item.id, weight)
      }
      for (const plate of survey.plates) {
        const [left, top, width, height] = plate.bounds
        if (!intersects([left, top, left + width, top + height], crop)) continue
        const weight = plateLevel(brush, plates, plate, z, detail)
        for (const id of plate.ids) covered.set(id, (covered.get(id) ?? 0) + weight)
      }
      brush.strokeStyle = ink
      for (const { item, box, inside, path, field } of layers) {
        if (
          item.kind !== 'area' ||
          item.type === 'water' ||
          item.type === 'waste' ||
          item.hidden ||
          !zoomOpacity(item, z) ||
          !intersects(box, crop)
        )
          continue
        if (item.samples && item.type !== 'forest') {
          vegetation(brush, item, woods, crop, z, detail)
          continue
        }
        const alpha = detail * (1 - (covered.get(item.id) ?? 0)) * zoomOpacity(item, z)
        if (!alpha) continue
        brush.globalAlpha = alpha
        const tile = tiles[item.type]
        if (field) field.draw(brush, crop, z, ink)
        else if (item.settlement) settlementArt(brush, item.settlement, z, ink)
        else if (item.webs) webbing(brush, item.webs, z)
        else if ((tile || item.type === 'forest' || item.type === 'mountains') && inside)
          scatter(brush, item, box, crop, z, tile, inside, atlas, ratios, woods)
        else if (item.type !== 'clearing') {
          brush.lineWidth = 0.8 / z
          brush.stroke(path)
        }
      }
    }
    brush.imageSmoothingQuality = 'low'
    brush.globalCompositeOperation = 'destination-out'
    for (const { item, box, path } of layers) {
      if (item.kind !== 'line' || item.hidden || !intersects(box, crop)) continue
      const water = item.type === 'river' || item.type === 'stream'
      if (!water && item.type !== 'road' && item.type !== 'path' && item.type !== 'wall') continue
      brush.globalAlpha = zoomOpacity(item, z)
      if (!brush.globalAlpha) continue
      brush.lineWidth = (water ? (item.type === 'river' ? 5.25 : 4.8) : 10.4) / z
      brush.stroke(path)
    }
    // The offshore distance test thins vegetation at the shore. The
    // vector clip also catches the few tips of branches over the water.
    brush.globalAlpha = 1
    brush.fill(coast.water, 'evenodd')
    rivers(brush, z, crop, ink, strength * 0.94)
    brush.restore()
    c.save()
    c.resetTransform()
    c.drawImage(marks, 0, 0)
    c.restore()
    c.lineJoin = c.lineCap = 'round'
    c.strokeStyle = ink
    c.save()
    // Intersect the individual exclusions so overlapping lines clear
    // their shared strip too. Only contour ink is removed.
    for (const name of seas)
      for (const gap of contourGaps(name, z)) {
        if (!intersects(gap, crop)) continue
        const [l, t, r, b] = gap
        c.beginPath()
        c.rect(crop[0], crop[1], dx * 2, dy * 2)
        c.rect(l, t, r - l, b - t)
        c.clip('evenodd')
      }
    for (const band of bands) {
      if (!intersects(band.box, crop)) continue
      c.globalAlpha = band.alpha * 0.94 * strength
      c.lineWidth = band.width / z
      c.stroke(band.path)
    }
    coast.draw(c, z, crop, strength * 0.94)
    c.restore()
    c.globalAlpha = 1
    for (const { item, path, box } of layers) {
      if (item.hidden || !zoomOpacity(item, z) || !intersects(box, crop)) continue
      const fade = zoomOpacity(item, z)
      if (item.kind === 'area') {
        if (item.type === 'water') {
          c.globalAlpha = fade * strength
          c.strokeStyle = ink
          c.setLineDash([])
          c.lineWidth = Math.min(item.shore?.[0] ?? 2.2, (item.shore?.[1] ?? 2.2) / z)
          c.stroke(path)
        }
        continue
      }
      if (item.type === 'road' || item.type === 'path') {
        c.globalAlpha = 0.94 * fade * (item.type === 'path' ? 0.8 : 1)
        dottedRoad(c, item, z, crop, ink)
        continue
      }
      if (item.type === 'river' || item.type === 'stream') continue
      const border = item.type === 'border'
      const width = item.type === 'wall' ? clamp(z / 24, 1, 4) : item.type === 'coast' ? 2.6 : 1
      c.globalAlpha = fade * strength
      c.strokeStyle = border ? vermilion : ink
      // Keep the small-scale pen width bounded even on wide estuaries.
      const weight = item.weight ?? 1
      const mark = item.type === 'coast' ? Math.min(2.2 * z * weight, 2.2) : width * weight
      const stroke = mark + (width * weight - mark) * detail
      c.lineWidth = stroke / z
      c.setLineDash(border ? [14 / z, 6 / z] : [])
      if (item.type === 'coast') {
        c.save()
        c.globalAlpha *= 0.28
        c.lineWidth = (stroke + 1.2) / z
        c.stroke(path)
        c.restore()
      }
      c.stroke(path)
    }
    c.restore()
    // The reference grades the completed sheet, including its ink and grain.
    // Do this in the terrain worker so a pan reuses the finished dark bitmap.
    // The canvas filter uses slightly less contrast than the CSS filter to
    // match the dark paper after compositing in Chromium.
    if (dark) {
      c.save()
      c.resetTransform()
      c.filter = grade
      c.drawImage(c.canvas, 0, 0)
      c.restore()
    }
    return blank
  }
}
