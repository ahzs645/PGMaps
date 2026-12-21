import { anchored, world, type Point, type Frame, type Camera } from './model'
export type Control = {
  frame: Frame
  camera: () => Camera
  move: (cam: Camera) => void
  inspect: (point: Point, action: 'hover' | 'pin' | 'touch' | 'key') => void
  point: () => Point
  reset: () => void
  release: () => void
}
export type InputProps = { control: Control; label: string }
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
function midpoint([a, b]: Point[]): Point {
  return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a
}
export function gestures(get: () => Control) {
  let start: Point | undefined,
    anchor: Point,
    initial: Camera,
    span = 0,
    drag = false,
    pinching = false
  function begin(points: Point[], touch: boolean) {
    const c = get()
    initial = c.camera()
    start = midpoint(points)
    anchor = world(start, initial, c.frame)
    span = points.length >= 2 ? Math.max(1, distance(points[0], points[1])) : 0
    pinching = span > 0
    drag = false
    if (touch && !pinching) c.inspect(anchor, 'touch')
  }
  function update(points: Point[], touch: boolean) {
    if (!points.length) return
    const c = get(),
      p = midpoint(points)
    if (!start) {
      if (!touch) c.inspect(world(p, c.camera(), c.frame), 'hover')
      return
    }
    if (points.length >= 2 && !pinching) begin(points, true)
    if (pinching) {
      if (points.length >= 2)
        c.move(anchored(anchor, p, (initial.zoom * distance(points[0], points[1])) / span, c.frame))
    } else if (touch) {
      c.inspect(world(p, c.camera(), c.frame), 'touch')
    } else if (drag || distance(p, start) > 3) {
      drag = true
      c.move(anchored(anchor, p, initial.zoom, c.frame))
    }
  }
  function end(touch: boolean, cancel = false) {
    if (!cancel && !touch && start && !drag && !pinching) get().inspect(anchor, 'pin')
    start = undefined
  }
  return { begin, update, end }
}
