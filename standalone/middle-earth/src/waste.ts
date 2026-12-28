import { clamp, type Area, type Box } from './model'
import { gridHash, sample } from './surveyGrid'
import { smooth, zoomOpacity } from './surveyText'
import { vegetationScale } from './vegetation'

const seed = 15939
const radii = [0.47202346, 0.86234339, 0.51757253, 0.49939849]
const margin = 7
type Site = { x: number; y: number; birth: number; hash: number }

// Match the two scales of density variation, sampled at the resolution
// each dot was born at. Zooming never changes an existing dot's eligibility.
function noise(x: number, y: number, span: number, key: number) {
  const i = Math.floor(x / span),
    j = Math.floor(y / span)
  const u = smooth(0, 1, x / span - i),
    v = smooth(0, 1, y / span - j)
  const row = (r: number) => (1 - u) * gridHash(i, r, key) + u * gridHash(i + 1, r, key)
  return ((1 - v) * row(j) + v * row(j + 1)) / 2 ** 32
}

// Bucket polygon edges by horizontal strip. Each strip includes neighbours
// within seven sheet units for the falloff at the edge of the wasteland.
function patch(area: Area) {
  type Edge = { x: number; y: number; dx: number; dy: number; end: number; left: number; right: number }
  const strips = new Map<number, Edge[]>()
  const water = area.fieldWater && new Set(area.fieldWater)
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [i, a] of area.poly.entries()) {
    box[0] = Math.min(box[0], a[0])
    box[1] = Math.min(box[1], a[1])
    box[2] = Math.max(box[2], a[0])
    box[3] = Math.max(box[3], a[1])
    const b = area.poly[(i + 1) % area.poly.length]
    const edge = {
      x: a[0],
      y: a[1],
      dx: b[0] - a[0],
      dy: b[1] - a[1],
      end: b[1],
      left: Math.min(a[0], b[0]) - margin,
      right: Math.max(a[0], b[0]) + margin,
    }
    const first = Math.floor(Math.min(a[1], b[1]) / margin) - 1
    const last = Math.floor(Math.max(a[1], b[1]) / margin) + 1
    for (let j = first; j <= last; j++) {
      let edges = strips.get(j)
      if (!edges) strips.set(j, (edges = []))
      edges.push(edge)
    }
  }
  function depth(x: number, y: number) {
    if (x < box[0] || x > box[2] || y < box[1] || y >= box[3]) return 0
    if (water?.has(Math.floor(y) * 2048 + Math.floor(x))) return 0
    let inside = false
    let distance = margin ** 2
    for (const edge of strips.get(Math.floor(y / margin)) ?? []) {
      if (x > edge.right) continue
      const { dx, dy } = edge
      const u = x - edge.x,
        v = y - edge.y
      if (edge.y > y !== edge.end > y && u < (dx * v) / dy) inside = !inside
      if (x < edge.left) continue
      const t = clamp((u * dx + v * dy) / (dx * dx + dy * dy || 1))
      distance = Math.min(distance, (u - t * dx) ** 2 + (v - t * dy) ** 2)
    }
    return inside ? Math.sqrt(distance) : 0
  }
  return { area, depth, box, fade: 0 }
}

type Patch = ReturnType<typeof patch>
function owner({ x, y, birth, hash }: Site, patches: Patch[]) {
  const roll = ((hash >>> 9) & 1023) / 1024
  let selected: Patch | undefined
  let floor = 0.15,
    edge = 0
  for (const region of patches) {
    const density = region.area.density ?? 1
    const heat =
      region.area.id === 'south-gorgoroth-waste' ? 1 - smooth(14, 85, Math.hypot(x - 1284.14, y - 751.09)) : 0
    if (roll >= density + (1 - density) * heat) continue
    const d = region.depth(x, y)
    if (!d) continue
    edge = Math.max(edge, d)
    if (!selected) {
      selected = region
      floor += 0.7 * heat
    }
  }
  if (!selected) return
  const level = Math.max(0, Math.ceil(birth))
  const unit = 12 / 2 ** level
  const key = seed + 131 * level
  const cluster = 0.6 * noise(x, y, 3.2 * unit, key) + 0.4 * noise(x, y, 8 * unit, key + 57)
  const opacity = smooth(0, 1, smooth(0, margin, edge))
  const chance = opacity * (floor + (1 - floor) * smooth(0.42, 0.56, cluster))
  if (((sample(hash, 77, 3) >>> 3) & 1023) / 1024 < chance) return selected
}

// Each subdivision keeps its parent's point and adds three new sites,
// choosing the more distant of two candidates in each unoccupied cell.
function site(depth: number, col: number, row: number, parent?: Site): Site {
  const span = 12 / 2 ** depth
  if (parent && Math.floor(parent.x / span) === col && Math.floor(parent.y / span) === row) return parent
  const bits = sample(col + 7919 * depth, row, seed + depth)
  const hash = sample(bits, col, row)
  const offset = (word: number) => 0.12 + (word & 65535) * (0.76 / 65536)
  let x = (col + offset(bits)) * span,
    y = (row + offset(bits >>> 16)) * span
  if (parent) {
    const u = (col + offset(hash)) * span,
      v = (row + offset(hash >>> 16)) * span
    if ((u - parent.x) ** 2 + (v - parent.y) ** 2 > (x - parent.x) ** 2 + (y - parent.y) ** 2) {
      x = u
      y = v
    }
  }
  const fraction = (sample(hash, 17, depth) & 0xffffff) / 2 ** 24
  const birth = depth ? depth - 1 + 0.5 * Math.log2(1 + 3 * fraction) : -9
  return { x: Math.fround(x), y: Math.fround(y), hash, birth: Math.fround(birth) }
}

function tile(regions: Patch[], depth: number, col: number, row: number) {
  const step = 192 / 2 ** depth
  const near = regions.filter(
    ({ box }) => box[0] < (col + 1) * step && box[2] > col * step && box[1] < (row + 1) * step && box[3] > row * step,
  )
  const dots: { point: Site; patch: Patch }[] = []
  if (!near.length) return dots
  function visit(level: number, i: number, j: number, parent?: Site) {
    const point = site(level, i, j, parent)
    if (level === depth) {
      const patch = owner(point, near)
      if (patch) dots.push({ point, patch })
      return
    }
    for (let r = 2 * j; r <= 2 * j + 1; r++) for (let c = 2 * i; c <= 2 * i + 1; c++) visit(level + 1, c, r, point)
  }
  // At high zoom the whole 16-by-16 tile descends from a single
  // coarse cell. Walk only its ancestor chain before splitting.
  const start = Math.max(0, depth - 4)
  let parent: Site | undefined
  for (let level = 0; level < start; level++)
    parent = site(level, col >> (start - level), row >> (start - level), parent)
  const count = 16 / 2 ** (depth - start)
  for (let j = row * count; j < (row + 1) * count; j++)
    for (let i = col * count; i < (col + 1) * count; i++) visit(start, i, j, parent)
  return dots
}

// A three-pixel sampling grid and mipmapped minification preserve the
// soft edge of subpixel marks, especially as new ones appear.
function stipple(ink: string) {
  const sheet = new OffscreenCanvas(128, 32)
  const c = sheet.getContext('2d')!
  c.fillStyle = ink
  for (const [i, radius] of radii.entries()) {
    c.beginPath()
    c.arc(32 * i + 16, 16, 3 * radius, 0, 2 * Math.PI)
    c.fill()
  }
  return sheet.transferToImageBitmap()
}

type Plot = (x: number, y: number, variant: number, size: number, alpha: number) => void
export function wasteSurvey(areas: Area[]) {
  const regions = areas.map(patch)
  const cache = new Map<number, ReturnType<typeof tile>>()
  return (crop: Box, z: number, plot: Plot) => {
    let visible = false
    for (const region of regions) {
      const [l, t, r, b] = region.box
      region.fade = zoomOpacity(region.area, z)
      if (region.fade > 0.003 && l < crop[2] && r > crop[0] && t < crop[3] && b > crop[1]) visible = true
    }
    if (!visible) return
    const { level, size } = vegetationScale(z)
    const depth = Math.min(8, Math.ceil(level))
    const step = 192 / 2 ** depth
    for (let row = Math.floor(crop[1] / step); row <= crop[3] / step; row++)
      for (let col = Math.floor(crop[0] / step); col <= crop[2] / step; col++) {
        const key = (4096 * depth + row) * 4096 + col
        let marks = cache.get(key)
        if (!marks) {
          marks = tile(regions, depth, col, row)
          if (cache.size >= 512) cache.delete(cache.keys().next().value!)
          cache.set(key, marks)
        }
        for (const {
          point: { x, y, birth, hash },
          patch: { fade },
        } of marks) {
          if (fade <= 0.003 || birth >= level || x < crop[0] || x > crop[2] || y < crop[1] || y > crop[3]) continue
          const age = clamp((level - birth) / 0.3)
          const scale = (age * (2 - age) * (0.55 + 0.45 * fade) * size) / z
          const alpha = 0.7 * Math.min(1, 3 * age) * Math.min(1, 1.5 * fade)
          plot(x, y, hash % 4, scale, alpha)
        }
      }
  }
}

export function wasteLayer(areas: Area[]) {
  const survey = wasteSurvey(areas)
  let stamps: { ink: string; image: ImageBitmap } | undefined
  return (c: OffscreenCanvasRenderingContext2D, crop: Box, z: number, ink: string) => {
    if (z <= 2) return
    if (stamps?.ink !== ink) {
      stamps?.image.close()
      stamps = { ink, image: stipple(ink) }
    }
    const { image } = stamps
    c.save()
    c.imageSmoothingQuality = 'medium'
    survey(crop, z, (x, y, index, scale, alpha) => {
      const span = (32 * scale) / 3
      c.globalAlpha = alpha
      c.drawImage(image, 32 * index, 0, 32, 32, x - span / 2, y - span / 2, span, span)
    })
    c.restore()
  }
}
