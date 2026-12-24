/** The stretch of a hole a log shows, in metres down the hole. Free of DOM access. */
export interface DepthView {
  top: number
  span: number
}

/** The closest a log zooms in: a few samples. */
const LEAST_SPAN_M = 5
/** Readings that stop before this share of the hole open the log on them, not on the empty rest. */
const MOSTLY_READ = 0.85
/** Room left under the last reading. */
const ROOM = 1.04

const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value))

/** What a log opens on: the hole, or the part of it with readings. */
export const fitView = (length: number, deepest: number): DepthView => ({
  top: 0,
  span:
    deepest > 0 && deepest < length * MOSTLY_READ ? Math.min(length, Math.max(LEAST_SPAN_M, deepest * ROOM)) : length,
})

/** Nearer (`factor` under 1) or further, keeping `at` where it is. Never past the hole or closer than a few metres. */
export function zoomView({ top, span }: DepthView, factor: number, at: number, length: number): DepthView {
  const next = clamp(span * factor, Math.min(LEAST_SPAN_M, length), length)
  return panView({ top: at - ((at - top) * next) / span, span: next }, 0, length)
}

export const panView = ({ top, span }: DepthView, metres: number, length: number): DepthView => ({
  top: clamp(top + metres, 0, length - span),
  span,
})

/** The view moved just enough to show a depth. */
export function showDepth(view: DepthView, depth: number, length: number): DepthView {
  if (depth < view.top) return panView(view, depth - view.top - view.span / 10, length)
  const under = depth - view.top - view.span
  return under > 0 ? panView(view, under + view.span / 10, length) : view
}
