/**
 * Draws what is shut on a floor: a door as itself, in red along its own opening, with a small badge that says how
 * it is shut to anyone who cannot tell the colours apart. Used by the floor overlay and by the Access editor.
 */
import type { XZ } from './areaShape'
import { drawingColours } from './presentation'
import type { ShutPlace } from './shutPlaces'

type Point = readonly [number, number]

/** A fob or an alarm is not a lock, so it is an outline and not a solid door. */
export const shutColour = (look: ShutPlace['look']) =>
  look === 'fob' || look === 'emergency' ? drawingColours.avoid : drawingColours.closed

/** Half of a drawn door's thickness, in metres, and the least it is on the screen, in pixels. */
const HALF = 0.11
const LEAST = 2.5

/** The door's own opening as a bar across the doorway. Returns false where it cannot be seen. */
export function drawShutDoor(
  context: CanvasRenderingContext2D,
  [a, b]: readonly [XZ, XZ],
  on: (at: XZ) => Point | null,
  scale: number,
  look: ShutPlace['look'],
): boolean {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  const half = Math.max(HALF, LEAST / scale)
  const [u, v] = [(-(b[1] - a[1]) / long) * half, ((b[0] - a[0]) / long) * half]
  const ring = [
    [a[0] + u, a[1] + v],
    [b[0] + u, b[1] + v],
    [b[0] - u, b[1] - v],
    [a[0] - u, a[1] - v],
  ].map((p) => on(p as unknown as XZ))
  if (ring.some((p) => !p)) return false
  const colour = shutColour(look)
  const solid = look === 'shut'
  context.beginPath()
  ring.forEach((p, i) => (i ? context.lineTo(...p!) : context.moveTo(...p!)))
  context.closePath()
  // A light edge keeps it apart from the walls in either appearance.
  context.lineJoin = 'round'
  context.lineWidth = solid ? 2 : 5
  context.strokeStyle = '#ffffff'
  context.stroke()
  context.fillStyle = solid ? colour : '#ffffff'
  context.fill()
  if (!solid) {
    context.lineWidth = 2
    context.strokeStyle = colour
    context.stroke()
  }
  return true
}

export const BADGE = 16
/** A lock, a key for a fob, an exclamation mark for an emergency exit, or a cross for a lift out of service. */
export function drawShutBadge(context: CanvasRenderingContext2D, [x, y]: Point, look: ShutPlace['look']) {
  context.save()
  context.beginPath()
  context.arc(x, y, BADGE / 2, 0, 2 * Math.PI)
  context.fillStyle = shutColour(look)
  context.fill()
  context.lineWidth = 1.5
  context.strokeStyle = '#ffffff'
  context.stroke()
  context.fillStyle = '#ffffff'
  context.lineCap = 'round'
  context.lineWidth = 1.6
  context.beginPath()
  if (look === 'shut') {
    context.roundRect(x - 3.5, y - 1, 7, 5, 1)
    context.fill()
    context.beginPath()
    context.arc(x, y - 1.2, 2.2, Math.PI, 0)
  } else if (look === 'fob') {
    context.arc(x - 2, y, 2.1, 0, 2 * Math.PI)
    context.moveTo(x + 0.1, y)
    context.lineTo(x + 4.6, y)
    context.moveTo(x + 3.4, y)
    context.lineTo(x + 3.4, y + 2)
  } else if (look === 'emergency') {
    context.moveTo(x, y - 4)
    context.lineTo(x, y + 0.8)
    context.moveTo(x, y + 3.6)
    context.lineTo(x, y + 3.7)
  } else {
    context.moveTo(x - 2.6, y - 2.6)
    context.lineTo(x + 2.6, y + 2.6)
    context.moveTo(x + 2.6, y - 2.6)
    context.lineTo(x - 2.6, y + 2.6)
  }
  context.stroke()
  context.restore()
}
