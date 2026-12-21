import {
  createLabelLayout,
  type LabelBox,
  type LabelLayout,
  type LabelCandidate,
} from '@pgmaps/geo-toolkit/map/illustration/labels'
import { screen, type Point, type View } from './model'
import type { Gloss } from './lettering'
import type { LetterSheet, Sprite } from './lettering.worker'

type Line = { sprite: Sprite; shade?: Sprite; size: number; height: number; alpha?: number }
type Painter = (c: CanvasRenderingContext2D, boxes: readonly LabelBox[]) => void
type Options = { value?: Gloss; alpha?: number; allowClipping?: boolean; allowOverlap?: boolean; angle?: number }
type Placement = {
  at: Point
  paint: Painter
  boxes: readonly LabelBox[]
  origin: Point
  index: number
  value?: Gloss
  alpha: number
  fade: number
  slide?: Slide
  seen: boolean
}
type Slide = { x: number; y: number; vx: number; vy: number }

// Critically damped, with time in seconds. Integrate only the change of
// anchor relative to the feature. Following the camera must incur no delay.
function slide(old: Placement, next: Placement, ms: number): Slide | undefined {
  const { vx = 0, vy = 0 } = old.slide ?? {}
  let { x = 0, y = 0 } = old.slide ?? {}
  if (old.index !== next.index) {
    x += old.boxes[0].x - old.origin[0] - (next.boxes[0].x - next.origin[0])
    y += old.boxes[0].y - old.origin[1] - (next.boxes[0].y - next.origin[1])
    if (Math.hypot(x, y) > 140) {
      next.fade = 0
      return
    }
    ms = Math.min(ms, 32)
  }
  const t = ms / 1000,
    rate = 24,
    decay = Math.exp(-rate * t)
  const ax = vx + rate * x,
    ay = vy + rate * y
  x = (x + t * ax) * decay
  y = (y + t * ay) * decay
  if (Math.hypot(x, y) < 0.3) return
  return { x, y, vx: (vx - rate * t * ax) * decay, vy: (vy - rate * t * ay) * decay }
}

export type LetterFrame = ReturnType<ReturnType<typeof letterMotion>>

export function letterMotion(sheet: LetterSheet) {
  const previous = new Map<object | string, Placement>()
  let last: number | undefined
  return (
    c: CanvasRenderingContext2D,
    view: View,
    layout: LabelLayout<Gloss>,
    time: number,
    still: boolean,
    ratio: number,
  ) => {
    const instant = still || last === undefined
    const dt = last === undefined ? 0 : Math.max(0, time - last)
    last = time
    const hits = createLabelLayout<Gloss>({ ...view, zoom: view.scale })
    let moving = false
    function draw(item: Placement) {
      if (item.fade <= 0) return
      const [x, y] = screen(view, item.at)
      const dx = x - item.origin[0] + (item.slide?.x ?? 0),
        dy = y - item.origin[1] + (item.slide?.y ?? 0)
      const boxes = dx || dy ? item.boxes.map((b) => ({ ...b, x: b.x + dx, y: b.y + dy })) : item.boxes
      const opacity = item.alpha * item.fade ** 2 * (3 - 2 * item.fade)
      // Reservations use destinations. Picking uses the actual visible glyphs.
      if (item.value && opacity > 0.2)
        hits.place({ alternatives: [boxes], value: item.value, allowOverlap: true, allowClipping: true })
      c.globalAlpha = opacity
      item.paint(c, boxes)
      c.globalAlpha = 1
    }
    function place(
      key: object | string,
      at: Point,
      candidate: LabelCandidate<Gloss> & { alpha?: number },
      paint: Painter,
    ) {
      const { value, alpha = 1, ...geometry } = candidate
      const result = layout.place(geometry)
      if (!result) return false
      const { boxes, index } = result
      const origin = screen(view, at)
      const old = previous.get(key)
      // Ignore momentary gaps opening up between two passing labels.
      // A new name waits 90 ms before fading in over 200 ms.
      const fade = instant ? 1 : old ? Math.min(1, old.fade + dt / 200) : -90 / 200
      const item: Placement = { at, origin, boxes, index, paint, value, alpha, fade, seen: true }
      if (!instant && old && (old.slide || old.index !== index)) item.slide = slide(old, item, dt)
      if (item.slide || item.fade < 1) moving = true
      previous.set(key, item)
      draw(item)
      return true
    }
    function sprites(lines: Line[]): Painter {
      return (c, boxes) => {
        const alpha = c.globalAlpha
        for (let i = 0; i < boxes.length; i++) {
          const { x, y, angle } = boxes[i]
          const { sprite: s, size, alpha: weight = 1 } = lines[i]
          c.globalAlpha = alpha * weight
          const k = size / sheet.em
          const w = s.width * k,
            h = sheet.height * k
          const res = size * ratio < 15 ? 0.5 : 1
          if (angle) {
            c.save()
            c.translate(x, y)
            c.rotate(angle)
          }
          c.drawImage(
            res === 1 ? sheet.bitmap : sheet.small,
            s.x * res,
            s.y * res,
            s.width * res,
            sheet.height * res,
            (angle ? 0 : x) - w / 2,
            (angle ? 0 : y) - h / 2,
            w,
            h,
          )
          // The survey clears the canopy around a fading name with
          // overlapping strokes. Accumulate that coverage in one pass,
          // behind the ink, so the outline can precede the letters.
          const shade = lines[i].shade
          if (shade && alpha < 1) {
            c.globalAlpha = 1 - (1 - alpha) ** 10
            c.drawImage(
              res === 1 ? sheet.bitmap : sheet.small,
              shade.x * res,
              shade.y * res,
              shade.width * res,
              sheet.height * res,
              (angle ? 0 : x) - w / 2,
              (angle ? 0 : y) - h / 2,
              w,
              h,
            )
          }
          if (angle) c.restore()
        }
      }
    }
    function caption(key: object, at: Point, lines: Line[], anchors: Point[], options: Options) {
      const { angle = 0, ...rest } = options
      const alternatives = anchors.map(([x, y]) => {
        let offset = 0
        return lines.map(({ sprite, size, height = size }) => {
          const box = {
            x: x - offset * Math.sin(angle),
            y: y + offset * Math.cos(angle),
            width: sprite.advance * size,
            height,
            angle,
          }
          offset += height
          return box
        })
      })
      place(key, at, { alternatives, ...rest }, sprites(lines))
    }
    function finish() {
      for (const [key, item] of previous) {
        if (!item.seen) {
          item.fade = instant ? 0 : item.fade - Math.min(dt, 50) / 150
          if (item.fade <= 0) previous.delete(key)
          else {
            moving = true
            draw(item)
          }
        }
        item.seen = false
      }
      return { moving, hit: (point: Point) => hits.hit(point, 8) }
    }
    return { caption, place, sprites, finish }
  }
}
