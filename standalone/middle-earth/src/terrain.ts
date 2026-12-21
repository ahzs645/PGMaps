import { clamp, type Area, type Box, type Line, type Point, type View } from './model'

type Brush = CanvasRenderingContext2D
export const ink = '#1f0b00'
export const paper = '#e1b66f'
export const vermilion = '#a9321a'
type Ink = { unit: number; width: number; height: number; paths: [number, number, number, number, string][] }

function trace(points: Point[]) {
  const path = new Path2D()
  for (const [x, y] of points) path.lineTo(x, y)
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

// Cache the engraved overview separately from the labels. At larger scales
// contours give way to the more detailed survey lines and individual symbols.
function engraving(source: Ink, letters: number[]) {
  const image = document.createElement('canvas')
  image.width = source.width * 2
  image.height = source.height * 2
  const c = image.getContext('2d')!
  c.scale(2 / source.unit, 2 / source.unit)
  const skip = new Set(letters)
  c.fillStyle = ink
  source.paths.forEach((p, i) => {
    if (!skip.has(i)) c.fill(new Path2D(p[4]), 'evenodd')
  })
  return image
}

// Offset the ocean side of the continuous coast. Alternating broad strokes
// and erasure keep narrow bays from crossing themselves inland.
function contours(features: (Line | Area)[]) {
  const coast = features.filter((f): f is Line => f.kind === 'line' && f.type === 'coast' && f.pts.length > 900)
  const path = trace(coast.flatMap((line) => line.pts))
  path.lineTo(2000, 1500)
  path.lineTo(2000, -200)
  path.closePath()
  const image = document.createElement('canvas')
  image.width = 3000
  image.height = 3400
  const c = image.getContext('2d')!
  c.scale(2, 2)
  c.translate(0, 200)
  c.lineJoin = 'round'
  c.strokeStyle = ink
  for (const r of [230, 135, 76, 48, 30, 18, 10, 4, 0]) {
    const width = r > 80 ? 0.85 : r > 20 ? 1.25 : r > 0 ? 1.7 : 3
    c.globalCompositeOperation = 'source-over'
    c.lineWidth = r * 2 + width
    c.stroke(path)
    if (!r) break
    c.globalCompositeOperation = 'destination-out'
    c.lineWidth = r * 2 - width
    c.stroke(path)
  }
  c.globalCompositeOperation = 'destination-out'
  c.fill(path)
  return image
}
function grain() {
  const tile = document.createElement('canvas')
  tile.width = tile.height = 256
  const c = tile.getContext('2d')!
  const pixels = c.createImageData(256, 256)
  for (let i = 0; i < pixels.data.length; i += 4) {
    let value = Math.imul(i + 1, 15485863)
    value = Math.imul(value ^ (value >>> 13), 0x85ebca6b) >>> 16
    pixels.data.fill(value & 1 ? 255 : 0, i, i + 3)
    pixels.data[i + 3] = (value >> 1) % 18
  }
  c.putImageData(pixels, 0, 0)
  return c.createPattern(tile, 'repeat')!
}
function texture(image: HTMLImageElement) {
  const tile = document.createElement('canvas')
  tile.width = image.width * 2
  tile.height = image.height * 2
  const c = tile.getContext('2d')!
  for (const x of [1, -1])
    for (const y of [1, -1]) {
      c.setTransform(x, 0, 0, y, x < 0 ? tile.width : 0, y < 0 ? tile.height : 0)
      c.drawImage(image, 0, 0)
    }
  return c.createPattern(tile, 'repeat')!
}

// A small vocabulary of pen strokes. Place marks on a stable sheet grid so a
// drag never re-seeds a wood or changes where a hill is.
const marks: Record<string, string> = {
  forest:
    'M0 10V4 M-2 4Q-6 4 -5 1Q-8 -2 -5 -4Q-5 -8 -1 -7Q2 -10 4 -6Q8 -5 6 -1Q8 2 4 3Q1 6 -2 4Z M-3 1l2 1 2 -1 M4 2l2 -2 M4 -1l1 -1 M-2 10h4',
  pines: 'M0 8V-6M0 -8L-5 1L-3 0L-6 4H6L3 0L5 1Z',
  mountains: 'M-10 6L-5 2L0 -7L6 1L11 5L6 4L2 1L1 5L-2 3L-5 5Z M-1 -5L-3 1L-1 0L1 -1 M0 -6L4 2M1 -2L2 2M-6 4L-2 0',
  hills: 'M-11 5Q-6 1 -4 -2Q0 -9 6 0L10 4Q4 -2 1 -3L4 3L0 -3Q-4 -3 -6 2Z',
  downs: 'M-12 2Q-8 3 -4 -1Q0 -5 6 0L12 2M1 -2L3 1M4 -1L6 2',
  marsh: 'M-8 1H8M-5 4H5M-2 7H2M-2 -1L-5 -5M0 -1V-7M2 -1L5 -5',
  grass: 'M-4 -1L0 2L3 -3M0 1L-1 -4',
  scrub: 'M-6 2L-4 -1L-1 1L1 -3L4 1L6 -1',
  waste: 'M-5 1L-3 1M0 -2L1 -2M4 0L6 0',
  fields: 'M-9 -5L6 -8L9 6L-7 7Z M-4 -6L-2 7 M0 -6L2 6 M4 -7L6 6',
  webs: 'M-5 -6L4 5M6 -5L-6 6M-5 0L0 -5L5 0L0 5Z',
}
function stamps() {
  return Object.fromEntries(
    Object.entries(marks).map(([name, path]) => {
      const tile = document.createElement('canvas')
      tile.width = tile.height = 84
      const c = tile.getContext('2d')!
      c.translate(42, 42)
      c.scale(3, 3)
      c.lineJoin = c.lineCap = 'round'
      c.strokeStyle = ink
      const mark = new Path2D(path)
      c.fillStyle = name === 'hills' ? ink : paper
      if (['forest', 'pines', 'mountains', 'hills'].includes(name)) c.fill(mark)
      c.lineWidth = name === 'fields' ? 0.32 : name === 'downs' ? 0.7 : name === 'forest' ? 1.4 : 1.1
      c.stroke(mark)
      if (name === 'mountains') {
        c.fillStyle = ink
        c.fill(new Path2D('M0 -7L5 1L10 5L5 3L1 -1L1 4L0 1Z'))
      }
      return [name, tile]
    }),
  )
}
// Keep the summit spacing in sheet units once the reader can see
// individual peaks. A fresh, denser grid at each zoom buries the passes.
function peak(c: Brush, x: number, y: number, z: number) {
  const seed = x * 17 + y * 23
  const size = 4.5 + 1.45 * Math.sin(seed)
  const height = size * (0.45 + 0.15 * Math.sin(seed * 2))
  const skew = Math.sin(seed * 3) * 0.16
  c.save()
  c.translate(x, y)
  c.scale(size, height)
  c.lineWidth = clamp(1.6 / z / height, 0.015, 0.052)
  c.strokeStyle = ink
  c.fillStyle = paper
  c.beginPath()
  c.moveTo(-0.54, 0.34)
  c.quadraticCurveTo(-0.37, 0.29, skew - 0.08, -0.44)
  c.quadraticCurveTo(skew, -0.7, skew + 0.1, -0.39)
  c.quadraticCurveTo(0.34, 0.24, 0.58, 0.34)
  c.lineTo(0.53, 0.43)
  c.bezierCurveTo(0.34, 0.2, 0.25, 0.55, 0.08, 0.39)
  c.lineTo(-0.04, 0.51)
  c.quadraticCurveTo(-0.15, 0.24, -0.52, 0.42)
  c.closePath()
  c.fill()
  c.stroke()
  // Short broken hatch strokes shade the lee side. Keep the pen weight
  // stable in screen pixels as the viewer moves into the pass.
  const strokes = clamp(Math.round(size * z * 0.19), 6, 52)
  c.lineWidth *= 0.52
  for (let i = 0; i < strokes; i++) {
    const t = i / strokes
    const sx = skew + (0.48 - skew) * t
    const sy = -0.53 + 0.89 * Math.pow(t, 0.73)
    const base = 0.24 + 0.11 * Math.sin(8 * t + seed) + 0.068 * Math.sin(seed + i * 15)
    c.beginPath()
    c.moveTo(sx, sy)
    c.quadraticCurveTo(sx - 0.018, sy + 0.16 * (1 - t), sx + 0.035, Math.max(sy, base))
    c.stroke()
    if (t > 0.6 || i % 2) continue
    c.beginPath()
    c.moveTo(skew - 0.025 - t * 0.29, -0.46 + t * 0.7)
    c.lineTo(skew - 0.064 - t * 0.42, 0.07 + t * 0.28 + 0.1 * Math.sin(seed + i))
    c.stroke()
  }
  c.restore()
}
function scatter(c: Brush, area: Area, path: Path2D, box: Box, crop: Box, z: number, tile: HTMLCanvasElement) {
  const field = area.type === 'fields'
  const base = field
    ? 46
    : area.type === 'mountains'
      ? 24
      : area.type === 'downs'
        ? 36
        : area.type === 'forest'
          ? 20
          : 22
  const level = 2 ** Math.round(Math.log2(z))
  const peaks = area.type === 'mountains' && level >= 8
  const spacing = peaks
    ? 3.05 / (area.density ?? 1)
    : (base / level / (area.density ?? 1)) *
      (area.type === 'forest'
        ? level < 8
          ? 0.52
          : 0.65
        : area.type === 'mountains'
          ? 0.74
          : area.type === 'downs'
            ? 1.35
            : 1)
  const left = Math.max(box[0], crop[0]),
    right = Math.min(box[2], crop[2])
  const top = Math.max(box[1], crop[1]),
    bottom = Math.min(box[3], crop[3])
  c.save()
  if (field) c.clip(path)
  // isPointInPath uses device pixels. Test in sheet coordinates instead.
  const matrix = c.getTransform()
  c.resetTransform()
  const marks: Point[] = []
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
      if (c.isPointInPath(path, x, y)) marks.push([x, y])
    }
  }
  c.setTransform(matrix)
  if (peaks) marks.sort((a, b) => a[1] - b[1])
  for (const [x, y] of marks) {
    if (peaks) {
      peak(c, x, y, z)
      continue
    }
    const size = (base * (1.42 + 0.32 * Math.sin(x * 24 + y * 13))) / Math.sqrt(level * z)
    if (area.type === 'forest' && level < 8) {
      c.drawImage(tile, x - size * 0.5, y - size * 0.38, size, size)
    }
    c.drawImage(tile, x - size / 2, y - size / 2, size, size)
  }
  c.restore()
}

export function terrain(art: Ink, letters: number[], background: HTMLImageElement, features: (Line | Area)[]) {
  const print = engraving(art, letters),
    pattern = texture(background),
    tiles = stamps(),
    sea = contours(features),
    fibre = grain()
  const layers = features.map((item) => {
    const points = item.kind === 'area' ? item.poly : item.pts
    return { item, path: trace(points), box: bounds(points) }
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
    const s = Math.min(1, 1.3 / z)
    pattern.setTransform(new DOMMatrix([s, 0, 0, s, 110, 90]))
    c.fillStyle = pattern
    c.fillRect(x - dx, y - dy, dx * 2, dy * 2)
    fibre.setTransform(new DOMMatrix([1 / z, 0, 0, 1 / z, x - dx, y - dy]))
    c.fillStyle = fibre
    c.fillRect(x - dx, y - dy, dx * 2, dy * 2)
    const detail = clamp((z - 0.8) / 0.85)
    c.imageSmoothingQuality = 'medium'
    if (z < 5) {
      c.globalAlpha = 0.62 * clamp(5 - z)
      c.drawImage(sea, 0, -200, 1500, 1700)
      c.globalAlpha = 1
    }
    if (detail < 1) {
      c.globalAlpha = 0.76 * (1 - detail)
      c.drawImage(print, 0, 0, art.width, art.height)
      c.imageSmoothingQuality = 'low'
      c.globalAlpha = 1
    }
    c.imageSmoothingQuality = 'low'
    c.strokeStyle = ink
    c.lineJoin = c.lineCap = 'round'
    for (const { item, path, box } of layers) {
      if (item.hidden || item.minZoom > z * 1.18 || !intersects(box, crop)) continue
      const fade = item.base ? detail : clamp((z / item.minZoom - 0.82) * 4)
      if (item.kind === 'area') {
        if (!fade) continue
        c.globalAlpha = fade
        const tile = tiles[item.type]
        if (tile) scatter(c, item, path, box, crop, z, tile)
        else if (item.type !== 'clearing') {
          c.lineWidth = (item.type === 'water' ? 1.5 : 0.8) / z
          c.stroke(path)
        }
        continue
      }
      const river = item.type === 'river',
        road = item.type === 'road' || item.type === 'path'
      const border = item.type === 'border'
      const width =
        item.type === 'path'
          ? 1.6
          : road
            ? clamp(1.6 + z * 0.18, 2, 3.7)
            : river
              ? clamp(z * 0.15, 1.4, 4)
              : item.type === 'coast'
                ? 2
                : 1
      c.globalAlpha =
        item.type === 'coast' ? 1 : Math.max(item.base ? 0.33 : 0, fade) * (item.type === 'path' ? 0.74 : 1)
      c.strokeStyle = border ? vermilion : ink
      c.lineWidth = (width * (item.weight ?? 1)) / z
      c.setLineDash(road ? [0.15 / z, (item.type === 'path' ? 13 : 5.5) / z] : border ? [14 / z, 6 / z] : [])
      c.stroke(path)
      if (river && width > 2.8) {
        c.strokeStyle = paper
        c.lineWidth = Math.max(0.6, width - 1.9) / z
        c.stroke(path)
      }
    }
    c.restore()
  }
}
