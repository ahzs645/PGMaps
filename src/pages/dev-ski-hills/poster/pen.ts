/// <reference lib="webworker" />
import type { DrawOp } from '@/lib/mapSheet/drawOps'
import { textWidth } from '@/lib/mapSheet/textMetrics'
import { BADGE_PATHS } from '../badgePaths'
import { ratingColor, type Rating } from '../skiHill'
import { trace, type Ink } from './paint'

export const FACE = 'Poster'
const SQUEEZE = 0.86
export type Point = [number, number]
export interface Box {
  x: number
  y: number
  w: number
  h: number
}
export interface Lettering {
  letters: Array<{ letter: string; x: number; y: number; turn: number }>
  boxes: Box[]
  bend: number
  start: Point
}

const font = (size: number) => `600 ${size}px ${FACE}, Inter, Arial, sans-serif`

/** A trail sign's outlines on its 16-unit square. */
function signShapes(rating: Rating | null): Array<{ at: Point; r: number } | { ring: Point[] }> {
  return BADGE_PATHS[rating ?? 'none'].map((path) => {
    const [x, y, ...rest] = (path.match(/-?[\d.]+/g) ?? []).map(Number)
    if (path.includes('a')) return { at: [x, y + rest[0]], r: rest[0] }
    if (path.includes('h'))
      return {
        ring: [
          [x, y],
          [x + rest[0], y],
          [x + rest[0], y + rest[1]],
          [x, y + rest[1]],
        ],
      }
    const ring: Point[] = [[x, y]]
    for (let i = 0; i < rest.length; i += 2) ring.push([rest[i], rest[i + 1]])
    return { ring }
  })
}

/**
 * Draws on the poster's canvas and writes the same down as the shared map sheet's operations (`src/lib/mapSheet`), so the
 * lines and names stay lines and text in a PDF or SVG.
 */
export class Pen {
  constructor(
    readonly ink: Ink,
    /** Points of the printed sheet to one unit of the page. */
    readonly points: number,
    readonly ops: DrawOp[] = [],
    /** Where this pen's page lies on the sheet, for the inset. */
    readonly origin: Point = [0, 0],
  ) {}

  private to = ([x, y]: readonly [number, number]): Point => [
    (x + this.origin[0]) * this.points,
    (y + this.origin[1]) * this.points,
  ]
  /** What follows is one named layer of the file. */
  layer(id: string, label: string, draw: () => void) {
    this.ops.push({ op: 'group', id, label, layer: true })
    draw()
    this.ops.push({ op: 'endGroup' })
  }
  picture(url: string, { x, y, w, h }: Box, width: number, height: number, format: 'JPEG' | 'PNG' = 'JPEG') {
    const [left, top] = this.to([x, y])
    const image = { kind: 'url' as const, url, format, width, height }
    this.ops.push({ op: 'image', x: left, y: top, w: w * this.points, h: h * this.points, image })
  }

  stroke(points: readonly Point[], color: string, width: number, dash: number[] = [], opacity = 1) {
    const { ink } = this
    const cap = dash.length ? 'butt' : 'round'
    ink.save()
    ink.lineCap = cap
    ink.lineJoin = 'round'
    ink.setLineDash(dash)
    ink.globalAlpha = opacity
    ink.strokeStyle = color
    ink.lineWidth = width
    trace(ink, points)
    ink.stroke()
    ink.restore()
    if (points.length < 2) return
    this.ops.push({
      op: 'path',
      parts: [points.map(this.to)],
      closed: false,
      stroke: {
        color,
        width: width * this.points,
        cap,
        join: 'round',
        ...(dash.length && { dash: dash.map((d) => d * this.points) }),
        ...(opacity < 1 && { opacity }),
      },
    })
  }
  fill(ring: readonly Point[], color: string, opacity = 1) {
    const { ink } = this
    ink.save()
    ink.globalAlpha = opacity
    ink.fillStyle = color
    trace(ink, ring, true)
    ink.fill()
    ink.restore()
    this.ops.push({
      op: 'path',
      parts: [ring.map(this.to)],
      closed: true,
      fill: color,
      ...(opacity < 1 && { fillOpacity: opacity }),
    })
  }
  rect({ x, y, w, h }: Box, color: string, opacity = 1) {
    this.fill(
      [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ],
      color,
      opacity,
    )
  }
  dot([x, y]: Point, r: number, color: string) {
    this.ink.fillStyle = color
    this.ink.beginPath()
    this.ink.arc(x, y, r, 0, 7)
    this.ink.fill()
    const [cx, cy] = this.to([x, y])
    this.ops.push({ op: 'circle', x: cx, y: cy, r: r * this.points, fill: color })
  }
  /** A box with rounded corners, square in the file. */
  panel({ x, y, w, h }: Box, radius: number, color: string, shadow = 0) {
    const { ink } = this
    ink.save()
    ink.shadowColor = 'rgba(16,32,48,.35)'
    ink.shadowBlur = shadow
    ink.fillStyle = color
    ink.beginPath()
    ink.roundRect(x, y, w, h, radius)
    ink.fill()
    ink.restore()
    const [left, top] = this.to([x, y])
    this.ops.push({ op: 'rect', x: left, y: top, w: w * this.points, h: h * this.points, fill: color })
  }

  private readonly widths = new Map<string, number>()
  width(text: string, size: number) {
    const key = `${size} ${text}`
    const known = this.widths.get(key)
    if (known !== undefined) return known
    this.ink.font = font(size)
    const wide = this.ink.measureText(text).width * SQUEEZE
    this.widths.set(key, wide)
    return wide
  }
  /** The size at which the sheet's own bold type is as wide as the poster's, and no taller. */
  private type(text: string, size: number) {
    return size * this.points * Math.min(1, this.width(text, size) / Math.max(1, textWidth(text, size, 'bold')))
  }
  write(text: string, x: number, y: number, size: number, color: string, halo = 0, align: 'left' | 'center' = 'left') {
    const { ink } = this
    const type = this.type(text, size)
    ink.save()
    ink.font = font(size)
    ink.textAlign = align
    ink.textBaseline = 'middle'
    ink.translate(x, y)
    ink.scale(SQUEEZE, 1)
    if (halo) {
      ink.lineJoin = 'round'
      ink.strokeStyle = '#ffffff'
      ink.lineWidth = halo * 2
      ink.strokeText(text, 0, 0)
    }
    ink.fillStyle = color
    ink.fillText(text, 0, 0)
    ink.restore()
    const [left, middle] = this.to([x, y])
    this.ops.push({
      op: 'text',
      x: left,
      y: middle,
      text,
      size: type,
      style: 'bold',
      color,
      align,
      baseline: 'middle',
      ...(halo && { halo: { color: '#ffffff', width: halo * 2 * this.points } }),
    })
  }
  along({ letters }: Lettering, size: number, color: string, halo: boolean) {
    const { ink } = this
    const text = letters.map(({ letter }) => letter).join('')
    const type = this.type(text, size)
    ink.save()
    ink.font = font(size)
    ink.textAlign = 'center'
    ink.textBaseline = 'middle'
    for (const pass of halo ? ['halo', 'fill'] : ['fill'])
      for (const { letter, x, y, turn } of letters) {
        ink.save()
        ink.translate(x, y)
        ink.rotate(turn)
        ink.scale(SQUEEZE, 1)
        if (pass === 'halo') {
          ink.lineJoin = 'round'
          ink.strokeStyle = '#ffffff'
          ink.lineWidth = size * 0.42
          ink.strokeText(letter, 0, 0)
        } else {
          ink.fillStyle = color
          ink.fillText(letter, 0, 0)
        }
        ink.restore()
      }
    ink.restore()
    // Its line is a little longer at both ends, so the last letters have somewhere to stand.
    const past = ({ x, y, turn }: Lettering['letters'][number], by: number): Point => [
      x + Math.cos(turn) * by,
      y + Math.sin(turn) * by,
    ]
    this.ops.push({
      op: 'textPath',
      path: [
        past(letters[0], -size),
        ...letters.map(({ x, y }): Point => [x, y]),
        past(letters[letters.length - 1], size),
      ].map(this.to),
      text,
      size: type,
      style: 'bold',
      color,
      align: 'center',
      baseline: 'middle',
      ...(halo && { halo: { color: '#ffffff', width: size * 0.42 * this.points } }),
    })
  }
  /** A run's sign, `size` across. */
  badge(rating: Rating | null, x: number, y: number, size: number) {
    const unit = size / 16
    const on = ([a, b]: Point): Point => [x + (a - 8) * unit, y + (b - 8) * unit]
    for (const shape of signShapes(rating))
      if ('ring' in shape) {
        const ring = shape.ring.map(on)
        this.stroke([...ring, ring[0], ring[1]], '#ffffff', 3 * unit)
        this.fill(ring, ratingColor(rating))
      } else {
        this.dot(on(shape.at), (shape.r + 1.5) * unit, '#ffffff')
        this.dot(on(shape.at), shape.r * unit, ratingColor(rating))
      }
  }
}
