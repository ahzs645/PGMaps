import {
  createLabelLayout,
  type LabelBox,
  type LabelLayout,
  type LabelCandidate,
} from '@pgmaps/geo-toolkit/map/illustration/labels'
import { screen, type Point, type View } from './model'
import type { Gloss } from './lettering'
import type { LetterSheet, Sprite } from './lettering.worker'

type Line = { shift?: number; sprite: Sprite; size: number; height: number; alpha?: number }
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
    mask?: CanvasRenderingContext2D,
  ) => {
    const { a: sx, d: sy } = c.getTransform()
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
      slot?: number,
    ) {
      const { value, alpha = 1, ...geometry } = candidate
      const result = layout.place(geometry)
      if (!result) return false
      const { boxes } = result
      const index = slot ?? result.index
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
        let turned = false
        for (let i = 0; i < boxes.length; i++) {
          const { x, y, angle = 0 } = boxes[i]
          const { sprite: s, size, alpha: weight = 1 } = lines[i]
          c.globalAlpha = alpha * weight
          const k = size / sheet.em
          const w = s.width * k,
            h = sheet.height * k
          const res = size * ratio < 15 ? 0.5 : 1
          // A curved name keeps glyphs far outside the view. Skip those before
          // changing the transform, which costs more than the stamp itself.
          const reach = Math.hypot(w, h) / 2
          if (x + reach < 0 || x - reach > view.width || y + reach < 0 || y - reach > view.height) continue
          if (!angle && turned) {
            c.setTransform(sx, 0, 0, sy, 0, 0)
            mask?.setTransform(sx, 0, 0, sy, 0, 0)
          }
          turned = !!angle
          const cosine = Math.cos(angle),
            sine = Math.sin(angle)
          const stamp = (target: CanvasRenderingContext2D, row: number) => {
            if (angle) target.setTransform(sx * cosine, sy * sine, -sx * sine, sy * cosine, sx * x, sy * y)
            target.drawImage(
              res === 1 ? sheet.bitmap : sheet.small,
              s.x * res,
              row * res,
              s.width * res,
              sheet.height * res,
              (angle ? 0 : x) - w / 2,
              (angle ? 0 : y) - h / 2,
              w,
              h,
            )
          }
          if (!mask) {
            stamp(c, s.maskY ?? s.y)
            continue
          }
          stamp(c, s.y)
          if (s.maskY !== undefined) {
            const a = alpha * weight
            // Repeated canopy passes in the survey clear the background
            // sooner than the lettering reaches full opacity.
            mask.globalAlpha = s.wide ? 1 - (1 - a) ** 10 : a
            stamp(mask, s.maskY)
            mask.globalAlpha = 1
          }
        }
        if (!turned) return
        c.setTransform(sx, 0, 0, sy, 0, 0)
        mask?.setTransform(sx, 0, 0, sy, 0, 0)
      }
    }
    function caption(key: object, at: Point, lines: Line[], anchors: Point[], options: Options) {
      const { angle = 0, ...rest } = options
      const alternatives = anchors.map(([x, y]) => {
        let offset = 0
        return lines.map(({ sprite, size, height = size, shift = 0 }) => {
          const box = {
            x: x + shift - offset * Math.sin(angle),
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
