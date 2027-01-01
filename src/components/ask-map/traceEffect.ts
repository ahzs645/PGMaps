import type { MapEffect, MapEffectFrame } from '@pgmaps/geo-toolkit/map'
import { easeInOut, pathBetween, type TracePath } from '@/lib/askMap/trace'
import type { Position } from '@/lib/askMap/types'

/** The outline runs all the way round in this long, whatever its size. */
export const TRACE_MS = 1150
/** The head burns out after it has closed the outline. */
const FADE_MS = 160
/** How much of the outline glows behind the head. */
const TAIL = 0.14
const TAIL_PIECES = 8

function stroke({ context, project }: MapEffectFrame, points: Position[]) {
  context.beginPath()
  let drawing = false
  for (const [lng, lat] of points) {
    const spot = project(lng, lat)
    if (!spot) drawing = false
    else if (drawing) context.lineTo(spot[0], spot[1])
    else {
      context.moveTo(spot[0], spot[1])
      drawing = true
    }
  }
  context.stroke()
}

function drawHead(frame: MapEffectFrame, path: TracePath, at: number, strength: number) {
  const { context, project } = frame
  for (let piece = 0; piece < TAIL_PIECES; piece++) {
    const near = piece / TAIL_PIECES
    const points = pathBetween(path, at - TAIL * (1 - near), at - TAIL * (1 - near - 1 / TAIL_PIECES))
    if (!points.length) continue
    context.globalAlpha = strength * (0.08 + 0.5 * near ** 2)
    context.lineWidth = 3 + 5 * near
    stroke(frame, points)
  }
  const [tip] = pathBetween(path, at - 0.0005, at).slice(-1)
  const spot = tip && project(tip[0], tip[1])
  if (!spot) return
  const glow = context.createRadialGradient(spot[0], spot[1], 0, spot[0], spot[1], 16)
  glow.addColorStop(0, '#ffffff')
  glow.addColorStop(0.18, '#ffffff')
  glow.addColorStop(0.32, path.colour)
  glow.addColorStop(1, `${path.colour}00`)
  context.globalAlpha = strength
  context.fillStyle = glow
  context.beginPath()
  context.arc(spot[0], spot[1], 16, 0, 2 * Math.PI)
  context.fill()
}

/** Every outline at once: a thin line laid down by a glowing head, islets fading in without one. */
export function traceEffect(paths: readonly TracePath[], startedAt: number): MapEffect {
  return (frame) => {
    const elapsed = performance.now() - startedAt
    if (elapsed < 0) return
    const { context } = frame
    const at = easeInOut(Math.min(1, elapsed / TRACE_MS))
    const burning = 1 - Math.min(1, Math.max(0, elapsed - TRACE_MS) / FADE_MS)
    context.lineCap = 'round'
    context.lineJoin = 'round'
    for (const path of paths) {
      context.strokeStyle = path.colour
      context.lineWidth = 1.5
      context.globalAlpha = path.main ? 0.95 : 0.95 * Math.min(1, elapsed / 400)
      context.setLineDash(path.dashed ? [6, 6] : [])
      stroke(frame, path.main ? pathBetween(path, 0, at) : path.points)
      context.setLineDash([])
      if (path.main && burning > 0) drawHead(frame, path, at, burning)
    }
  }
}
