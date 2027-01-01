import { gridHash, sample } from './surveyGrid'
import { clamp, type Area, type Box, type Point } from './model'
import { smooth, zoomOpacity } from './surveyText'

// Birth levels are continuous, even though the source grid is hierarchical.
// Existing trees remain anchored while new ones grow between them.
export function vegetationScale(z: number) {
  const reference = clamp(z, 1.4, 1.44)
  const size = (reference / 1.44) * (z <= reference ? 1 : ((z / reference) ** -1.8 + 2.4 ** -4) ** -0.25)
  return { size, level: Math.max(0, Math.log2((2 * z) / size)) }
}

export type ForestGrid = {
  poly: Point[]
  box: Box
  holes: Point[][]
  pines: { poly: Point[]; share: number }[]
  water: number[]
}

// At depth five even the widest margin fits in two map units.
// Horizontal strips keep the distance test local on large forests.
function boundary(poly: Point[]) {
  const strips = new Map<number, number[]>()
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length]
    for (let row = Math.floor(Math.min(a[1], b[1]) / 2) - 1; row <= Math.floor(Math.max(a[1], b[1]) / 2) + 1; row++) {
      let strip = strips.get(row)
      if (!strip) strips.set(row, (strip = []))
      strip.push(i)
    }
  }
  return (x: number, y: number) => {
    let inside = false,
      distance = 4
    for (const i of strips.get(Math.floor(y / 2)) ?? []) {
      const a = poly[i],
        b = poly[(i + 1) % poly.length]
      if (x > Math.max(a[0], b[0]) + 2) continue
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        u = x - a[0],
        v = y - a[1]
      if (a[1] > y !== b[1] > y && u < (dx * v) / dy) inside = !inside
      if (x < Math.min(a[0], b[0]) - 2) continue
      const t = clamp((u * dx + v * dy) / (dx * dx + dy * dy || 1))
      distance = Math.min(distance, (u - t * dx) ** 2 + (v - t * dy) ** 2)
    }
    return inside ? Math.sqrt(distance) : 0
  }
}
function region(grid: ForestGrid) {
  return {
    edge: boundary(grid.poly),
    holes: grid.holes.map(boundary),
    pines: grid.pines.map((p) => ({ contains: boundary(p.poly), share: p.share })),
    water: new Set(grid.water),
  }
}
const regions = new WeakMap<ForestGrid, ReturnType<typeof region>>()

function variation(x: number, y: number, step: number, seed: number) {
  const col = Math.floor(x / step),
    row = Math.floor(y / step)
  const u = smooth(0, 1, x / step - col),
    v = smooth(0, 1, y / step - row)
  const line = (j: number) => gridHash(col, j, seed) * (1 - u) + gridHash(col + 1, j, seed) * u
  return ((1 - v) * line(row) + v * line(row + 1)) / 2 ** 32
}

// Specimen rows follow the order in the packed survey sheet.
const styles = [
  { edge: 0, inner: 22, count: 28, band: 1.55, thin: 1, keep: 1, glade: 0.006 },
  { edge: 68, inner: 90, count: 20, band: 1.6, thin: 1, keep: 1, glade: 0.012 },
  { edge: 128, inner: 144, count: 16, band: 1.9, thin: 0.8, keep: 0.9, glade: 0.02 },
  { edge: 178, inner: 198, count: 18, band: 1.7, thin: 1, keep: 1, glade: 0.015 },
  { edge: 234, inner: 250, count: 10, band: 99, thin: 0.92, keep: 0.9, glade: 0.03 },
]
type TreeSite = { x: number; y: number; hash: number; birth: number }

// Retain the parent in its quadrant. The other three children use the
// more distant of two candidates in normalised cell coordinates.
function treeSite(depth: number, i: number, j: number, parent?: TreeSite): TreeSite {
  const w = 14.8 / 2 ** depth,
    h = 12.8 / 2 ** depth
  if (parent && Math.floor(parent.x / w) === i && Math.floor(parent.y / h) === j) return parent
  const bits = sample(i + 7919 * depth, j, 31777 + depth),
    hash = sample(bits, i, j)
  const offset = (word: number) => 0.12 + ((word & 65535) * 0.76) / 65536
  let x = i + offset(bits),
    y = j + offset(bits >>> 16)
  if (parent) {
    const u = i + offset(hash),
      v = j + offset(hash >>> 16)
    const px = parent.x / w,
      py = parent.y / h
    if ((u - px) ** 2 + (v - py) ** 2 > (x - px) ** 2 + (y - py) ** 2) {
      x = u
      y = v
    }
  }
  const fraction = (sample(hash, 17, depth) & 0xffffff) / 2 ** 24
  const birth = depth ? depth - 1 + Math.log2(1 + 3 * fraction) / 2 : -9
  return { x: Math.fround(x * w), y: Math.fround(y * h), hash, birth: Math.fround(birth) }
}

// Keep one small margin around the last view. Dragging across the
// same stand then only culls and sorts marks, even at full zoom.
const recent = new Map<ForestGrid, { level: number; bounds: Box; points: number[] }>()
function fineMarks(grid: ForestGrid, kind: number, crop: Box, level: number) {
  const last = recent.get(grid)
  if (
    last &&
    level === last.level &&
    crop[0] >= last.bounds[0] &&
    crop[1] >= last.bounds[1] &&
    crop[2] <= last.bounds[2] &&
    crop[3] <= last.bounds[3]
  )
    return last.points
  const padX = (crop[2] - crop[0]) / 10,
    padY = (crop[3] - crop[1]) / 10
  const bounds: Box = [crop[0] - padX, crop[1] - padY, crop[2] + padX, crop[3] + padY]
  let shape = regions.get(grid)
  if (!shape) regions.set(grid, (shape = region(grid)))
  const { edge, holes, pines, water } = shape
  const style = styles[kind]
  const depth = Math.ceil(level),
    step = 14.8 / 2 ** depth
  const points: number[] = []
  const [l, t, r, b] = grid.box
  const left = Math.max(l, bounds[0]),
    top = Math.max(t, bounds[1]),
    right = Math.min(r, bounds[2]),
    bottom = Math.min(b, bounds[3])
  function visit(n: number, i: number, j: number, parent?: TreeSite) {
    const w = 14.8 / 2 ** n,
      h = 12.8 / 2 ** n
    if (i * w > right || (i + 1) * w < left || j * h > bottom || (j + 1) * h < top) return
    const point = treeSite(n, i, j, parent)
    if (n < depth) {
      for (let row = 2 * j; row <= 2 * j + 1; row++)
        for (let col = 2 * i; col <= 2 * i + 1; col++) visit(n + 1, col, row, point)
      return
    }
    const { x, y, hash, birth } = point
    if (birth >= level || water.has(Math.floor(y) * 2048 + Math.floor(x))) return
    const distance = edge(x, y)
    if (!distance || holes.some((test) => test(x, y))) return
    const choice = sample(hash, 101, 3),
      index = choice >>> 3
    const pine = pines.find((p) => p.contains(x, y))
    let mark
    if (pine && (sample(hash, 31, 7) & 65535) / 65536 < Math.min(pine.share, kind === 3 ? 0.13 : 1))
      mark = 278 + (index % 16)
    else {
      if (((choice >>> 10) & 1023) / 1024 >= style.thin) return
      const initial = Math.sqrt(14.8 * 12.8) / 2 ** Math.max(0, Math.ceil(birth))
      if (distance < Math.min(3.2 * step * 0.999, style.band * initial, 2 * style.band * step))
        mark = style.edge + (index % (style.inner - style.edge))
      else {
        if (((choice >>> 20) & 1023) / 1024 >= style.keep || variation(x, y, 2.5, 31 + kind) <= 2.2 * style.glade)
          return
        mark = style.inner + (index % style.count)
      }
    }
    const scale =
      (0.9 + (0.2 * (choice & 1023)) / 1024) * (0.86 + 0.28 * variation(x, y, 9, 77)) * (kind === 0 ? 1.12 : 1)
    points.push(birth * 1000, x * 1000, y * 1000, mark, scale * 1000, 6400)
  }
  for (let j = Math.floor(top / 12.8); j <= bottom / 12.8; j++)
    for (let i = Math.floor(left / 14.8); i <= right / 14.8; i++) visit(0, i, j)
  recent.delete(grid)
  recent.set(grid, { level, bounds, points })
  if (recent.size > 6) recent.delete(recent.keys().next().value!)
  return points
}

export function vegetation(
  c: OffscreenCanvasRenderingContext2D,
  area: Area,
  woods: ImageBitmap,
  crop: Box,
  z: number,
  opacity: number,
) {
  const fade = zoomOpacity(area, z)
  if (fade < 0.003) return
  const pine = area.type === 'pines'
  const forest = area.type === 'forest'
  const tree = pine || forest
  const { size, level } = vegetationScale(z)
  const fine = level > 4 && area.forestGrid
  const points = fine ? fineMarks(fine, area.wood ?? 4, crop, level) : area.samples
  if (!points) return
  const side = tree ? 72 : 66
  // Dense woods have four nine-bit specimen choices, open woods two.
  // Index zero leaves the paper exposed in a glade.
  const variant = 512 ** (size < 1.43 ? 0 : area.openWood || level <= 2 ? 1 : level <= 3 ? 2 : 3)
  const extent = pine ? 13 : forest && !area.openWood ? 8 : 11
  const siteScale = 1 - smooth(24, 36, z)
  if (area.openWood) opacity *= 0.92
  const tile = woods.width / 16
  // The five fallback styles occupy four rows each before the survey marks.
  const row = tree ? 20 * tile : woods.height - tile
  const visible: number[] = []
  // Six fields per mark, packed during preparation. Cull by birth first.
  for (let i = 0; i < points.length && points[i] < level * 1000; i += 6) {
    const x = points[i + 1] / 1000,
      y = points[i + 2] / 1000
    if (x >= crop[0] && x <= crop[2] && y >= crop[1] && y <= crop[3]) visible.push(i)
  }
  if (tree) visible.sort((a, b) => points[a + 2] - points[b + 2])
  for (const i of visible) {
    const mark = forest && !fine ? (Math.floor(points[i + 3] / variant) % 512) - 1 : points[i + 3]
    if (mark < 0) continue
    const age = clamp((level - points[i] / 1000) / 0.3)
    const specimen = points[i + 4]
    const clearanceScale = specimen < 0 ? siteScale : 1
    if (clearanceScale <= 0.01) continue
    const scale = size * age * (2 - age) * (0.55 + 0.45 * fade) * clearanceScale
    const clearance = ((points[i + 5] / 100) * z) / (extent * scale * 0.8)
    if (clearance <= 0.16) continue
    const span = ((((side / 3) * scale * Math.abs(specimen)) / 1000) * Math.min(1, clearance)) / z
    c.globalAlpha = opacity * Math.min(1, 3 * age) * Math.min(1, 1.5 * fade) * smooth(0.16, 0.34, clearance)
    c.drawImage(
      woods,
      (mark % 16) * tile,
      row + Math.floor(mark / 16) * tile,
      side,
      side,
      points[i + 1] / 1000 - span / 2,
      points[i + 2] / 1000 - span / 2,
      span,
      span,
    )
  }
}
