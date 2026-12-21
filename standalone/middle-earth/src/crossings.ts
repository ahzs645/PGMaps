import type { LabelLayout } from '@pgmaps/geo-toolkit/map/illustration/labels'
import type { Gloss } from './lettering'
import { clamp, fitScale, screen, type Label, type Landmark, type Place, type Point, type View } from './model'
import { smooth } from './surveyText'

type Brush = CanvasRenderingContext2D

export type Crossing = {
  at: Point
  angle: number
  broken: boolean
  unit: number
  limit: number
  samples: Point[]
  caption?: {
    id: string
    angle: number
    awkward: boolean
    fade?: number
    positions: [number, number, number, number, number, number][]
  }
}

export type Presentation = {
  offsets: Record<number, Point>
  upright: boolean
  start: number
  covers: string[]
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t

// Width and opening are two different measurements. The narrowing ink mark
// becomes a crossing only as the river acquires an interior between its banks.
function sample(values: number[][], z: number) {
  const at = clamp(16 * Math.log2(z), 0, values.length - 1)
  const i = Math.floor(at)
  return (k: number) => mix(values[i][k], values[Math.ceil(at)][k], at - i)
}

export function crossingFootprint(p: Place, z: number) {
  const mark = p.crossing
  if (!mark || p.symbol === 'ford') return null
  const value = sample(mark.samples, z)
  const alpha = smooth(0.1, 0.7, value(1))
  if (alpha <= 0.003) return null
  const bank = value(0)
  return {
    at: mark.at,
    angle: mark.angle,
    alpha,
    width: (bank + 2 * Math.max(9, 0.3 * bank)) / z,
    span: (2 * (clamp(0.45 * bank, 8, 22) + 1)) / z,
  }
}

// The name follows the surveyed mark, whereas the enlarged symbol snaps to
// the point where the actual road intersects the river.
export function crossingCaption(p: Place, name: Label, v: View) {
  const spec = p.crossing?.caption
  if (!spec || spec.id !== name.id) return null
  const z = v.scale
  const fit = fitScale(v.width, v.height)
  const t = Math.max(
    spec.awkward ? smooth(1.3 * fit, 3 * fit, z) : 0,
    spec.fade ? smooth(0.9 * spec.fade, 1.6 * spec.fade, z) : 0,
  )
  const [x, y] = screen(v, p.at)
  const pos = sample(spec.positions, z)
  const cap = mix(pos(2), pos(5), t)
  const size = cap / (name.typeface?.ratio ?? 0.86)
  return {
    x: x + mix(pos(0), pos(3), t),
    y: y + mix(pos(1), pos(4), t) + size * 0.09,
    size,
    leading: 1.3 * cap,
    angle: spec.angle * (1 - t),
    glossSize: size * (name.gloss?.ratio ?? 0.75),
  }
}

function ford(c: Brush, bank: number) {
  const count = Math.max(3, Math.round(bank / 6))
  c.beginPath()
  for (let i = 0; i < count; i++) {
    const y = ((i + 0.5) / count - 0.5) * bank
    const r = 1.1 + 0.25 * (i % 3)
    const x = i % 2 ? 0.4 : -0.4
    c.moveTo(x + 1.25 * r, y)
    c.ellipse(x, y, 1.25 * r, r, 0, 0, 2 * Math.PI)
  }
  c.fill()
  c.beginPath()
  for (let i = 0; i < 2 * count; i++) {
    const y = ((i + 0.5) / (2 * count) - 0.5) * bank
    for (const side of [-1, 1]) {
      c.moveTo(side * 3, y)
      c.lineTo(side * 6, y)
    }
  }
  c.lineWidth = 0.6
  c.stroke()
}

function bridge(c: Brush, mask: Brush | undefined, bank: number, broken: boolean, alpha: number, paper: string) {
  const end = bank / 2 + Math.max(9, 0.3 * bank)
  const side = clamp(0.45 * bank, 8, 22)
  const gap = broken ? 0.1 * bank : 0
  const spans = broken
    ? [
        [-end, -gap],
        [gap, end],
      ]
    : [[-end, end]]
  for (const [a, b] of spans) {
    // The opening in the road continues all the way to the landings.
    if (mask) mask.fillRect(-side - 1, a, side * 2 + 2, b - a)
    c.globalAlpha = alpha * 0.16
    c.fillRect(-side, a, side * 2, b - a)
    c.globalAlpha = alpha
    c.beginPath()
    for (const direction of [-1, 1]) {
      const x = side * direction
      c.moveTo(1.5 * x, a)
      c.lineTo(x, Math.max(a, -bank / 2))
      c.lineTo(x, Math.min(b, bank / 2))
      c.lineTo(1.5 * x, b)
    }
    c.lineWidth = 1.7
    c.stroke()
    c.beginPath()
    for (const x of [-0.45 * side, 0, 0.45 * side]) {
      c.moveTo(x, a + 1)
      c.lineTo(x, b - 1)
    }
    c.lineWidth = 0.5
    c.globalAlpha = alpha * 0.55
    c.stroke()
    c.globalAlpha = alpha
    if (!mask) {
      c.save()
      c.fillStyle = paper
      c.fillRect(-side - 1, a, side * 2 + 2, b - a)
      c.restore()
    }
  }
  c.beginPath()
  for (let y = 1.6 - bank / 2; y < bank / 2; y += 3.2) {
    if (Math.abs(y) < gap) continue
    for (const dir of [-1, 1]) {
      c.moveTo(dir * side, y)
      c.lineTo(dir * (side - 1.6), y)
    }
  }
  c.lineWidth = 0.7
  c.stroke()
  c.beginPath()
  const arches = Math.max(1, Math.round(bank / 16))
  const spacing = bank / arches
  for (let i = 0; i < arches; i++) {
    const y = -bank / 2 + (i + 0.5) * spacing
    if (broken && Math.abs(y) < gap + spacing / 2) continue
    for (const dir of [-1, 1]) {
      c.moveTo(dir * side, y - (dir * spacing) / 2)
      c.ellipse(
        dir * side,
        y,
        Math.min(spacing * (dir > 0 ? 0.4 : 0.25), dir > 0 ? 6 : 3),
        spacing / 2,
        0,
        (-dir * Math.PI) / 2,
        Math.PI - (dir * Math.PI) / 2,
      )
    }
  }
  if (broken)
    for (const dir of [-1, 1]) {
      const y = dir * gap
      c.moveTo(-side, y)
      c.lineTo(-0.3 * side, y + 1.2 * dir)
      c.lineTo(0.2 * side, y - 0.8 * dir)
      c.lineTo(side, y + 0.6 * dir)
    }
  c.lineWidth = 1.4
  c.stroke()
}

function engraved(c: Brush, isFord: boolean, size: number) {
  c.scale(size, size)
  c.beginPath()
  for (const dir of [-1, 1]) {
    const x = isFord ? 0.42 : 0.375
    const y = dir * (isFord ? 0.16 : 0.021)
    c.moveTo(-x, y)
    c.lineTo(x, y)
    if (!isFord)
      for (const edge of [-1, 1]) {
        c.moveTo(edge * x, 0.42 * dir)
        c.quadraticCurveTo(edge * 0.135, 0.147 * dir, edge * 0.36, y)
      }
  }
  // The survey swells the engraved strokes at small scales, independently
  // of the fixed-weight rails that replace them on the enlarged map.
  c.lineWidth = 2.1 * (isFord ? 0.12 : 0.1)
  c.stroke()
}

// Lettering is composited front to back. A separate mask removes the
// underlying banks and road dots while retaining the worker's paper grain.
export function drawCrossing(c: Brush, p: Place, v: View, ink: string, paper: string, mask?: Brush) {
  const mark = p.crossing
  if (!mark) return false
  const z = v.scale
  const value = sample(mark.samples, z)
  const open = smooth(0.1, 0.7, value(1))
  const alpha = c.globalAlpha
  const isFord = p.symbol === 'ford'
  c.save()
  c.lineCap = c.lineJoin = 'round'
  c.strokeStyle = c.fillStyle = ink
  if (open > 0.003) {
    const [x, y] = screen(v, mark.at)
    c.save()
    c.translate(x, y)
    c.rotate(mark.angle)
    c.globalAlpha = alpha * open
    if (isFord) ford(c, value(0))
    else {
      if (mask) {
        mask.save()
        mask.translate(x, y)
        mask.rotate(mark.angle)
        // The deck fades in over bare paper, never over a dotted road.
        mask.globalAlpha = 1
        mask.fillStyle = '#000'
      }
      bridge(c, mask, value(0), mark.broken, alpha * open, paper)
      mask?.restore()
    }
    c.restore()
  }
  if (open < 0.999) {
    const [x, y] = screen(v, p.at)
    c.translate(x, y)
    c.globalAlpha = alpha * (1 - open)
    const size = mark.unit * Math.min(z, mark.limit) * (1 - 0.5 * open)
    engraved(c, isFord, size)
    if (mask && z >= fitScale(v.width, v.height) * 0.8) {
      mask.save()
      mask.translate(x, y)
      mask.globalAlpha = alpha * (1 - open)
      mask.strokeStyle = '#000'
      mask.lineJoin = mask.lineCap = 'round'
      const pad = size * (0.05 + 0.16 * (isFord ? 0.45 : 0.38))
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4
        mask.save()
        mask.translate(pad * Math.cos(angle), pad * Math.sin(angle))
        engraved(mask, isFord, size)
        mask.restore()
      }
      mask.restore()
    }
  }
  c.restore()
  return true
}

type Drawing = Omit<Landmark, 'svg'> & { img: HTMLImageElement }

// Make each silhouette once and only when its illustration becomes visible.
// Dilation follows the transparent SVG edges instead of clearing a square.
function halo(img: HTMLImageElement) {
  const tile = document.createElement('canvas')
  tile.width = tile.height = 314
  const brush = tile.getContext('2d')!
  for (const radius of [15, 8.25, 0]) {
    const count = radius ? Math.max(12, Math.ceil(1.8 * radius)) : 1
    for (let j = 0; j < count; j++) {
      const angle = (j / count) * Math.PI * 2
      brush.drawImage(img, 29 + radius * Math.cos(angle), 29 + radius * Math.sin(angle), 256, 256)
    }
  }
  return tile
}

export function createLandmarks(
  drawings: Drawing[],
  translations: ReadonlyMap<string, Gloss>,
  ink: string,
  paper: string,
) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const entries = drawings.map((mark) => ({
    mark,
    halo: undefined as HTMLCanvasElement | undefined,
    on: undefined as boolean | undefined,
    changed: -Infinity,
    from: 0,
  }))
  return (c: Brush, v: View, layout: LabelLayout<Gloss>, mask?: Brush) => {
    const shown = Object.assign(new Set<string>(), { moving: false })
    const now = performance.now()
    const z = v.scale
    const step = Math.floor(4 * Math.log2(z) + 1e-6)
    const grow = clamp(z, 8, 128) / 8
    for (const entry of entries) {
      const { at, id, place, name, img, scale = 1, grow: power = 0, zMax = Infinity, presentation } = entry.mark
      if (!presentation) continue
      const { offsets, start, upright, covers } = presentation
      const offset = offsets[step]
      // Reversing a wheel gesture close to a threshold should not make
      // the compact symbol and full drawing flicker back and forth.
      const on = !!offset && z >= start / (entry.on ? 1.06 : 1) && z < zMax * (entry.on ? 1.06 : 1)
      const phase = smooth(0, 220, now - entry.changed)
      if (entry.on === undefined || reduced.matches) {
        entry.on = on
        entry.changed = -Infinity
      } else if (entry.on !== on) {
        entry.from = mix(entry.from, Number(entry.on), phase)
        entry.changed = now
        entry.on = on
      }
      const alpha = mix(entry.from, Number(on), smooth(0, 220, now - entry.changed))
      if (alpha <= 0 && !on) continue
      const [cx, cy] = screen(v, at)
      const x = cx + (offset?.[0] ?? 0),
        y = cy + (offset?.[1] ?? 0)
      const size = 72 * scale * grow ** (0.16 + power)
      const top = y - (size * 5) / 6
      const baseline = y + size / 6 + 18
      if (x < -180 || x > v.width + 180 || top > v.height || baseline < -12) continue
      if (now - entry.changed < 220) shown.moving = true
      if (alpha > 0.5) {
        shown.add(id)
        if (place) shown.add(place)
        if (name) shown.add(name)
        for (const key of covers) shown.add(key)
      }
      if (!alpha) continue
      const font = '400 ' + 12 / 0.86 + 'px ' + (upright ? 'Upright' : 'Wynn')
      if (mask) {
        const tile = (entry.halo ??= halo(img))
        const pad = (size * 29) / 256
        mask.save()
        mask.globalAlpha = alpha
        mask.drawImage(tile, x - size / 2 - pad, top - pad, size + 2 * pad, size + 2 * pad)
        mask.font = font
        mask.textAlign = 'center'
        mask.textBaseline = 'alphabetic'
        mask.strokeStyle = '#000'
        mask.lineWidth = 18
        mask.lineJoin = 'round'
        mask.strokeText(name, x, baseline)
        mask.restore()
      }
      c.save()
      c.globalAlpha = alpha
      c.imageSmoothingQuality = 'high'
      c.drawImage(img, x - size / 2, top, size, size)
      c.font = font
      c.textAlign = 'center'
      c.textBaseline = 'alphabetic'
      if (!mask) {
        c.lineJoin = 'round'
        c.lineWidth = 4.2
        c.strokeStyle = paper
        c.strokeText(name, x, baseline)
      }
      c.fillStyle = ink
      c.fillText(name, x, baseline)
      const width = c.measureText(name).width
      c.restore()
      if (alpha > 0.2)
        layout.place({
          alternatives: [
            [
              { x, y: top + size / 2, width: size, height: size },
              { x, y: baseline - 6, width, height: 14 },
            ],
          ],
          allowOverlap: true,
          allowClipping: true,
          value: translations.get(name) ?? { title: name },
        })
    }
    return shown
  }
}
