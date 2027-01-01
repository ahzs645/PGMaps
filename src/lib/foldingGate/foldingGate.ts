/**
 * The one way to put a folding gate in a scene, as across the front of a shop: narrow panels between upright posts that
 * hang from a track and fold together at its end (docs/folding-gate.md). The same list of faces comes back however far it is
 * open, so a scene can move the corners it has in place of making them anew. No DOM and no map. The plan's two axes can
 * run either way round.
 */
export type GatePoint = [x: number, y: number, up: number]
type XY = readonly number[]

export interface FoldingGate {
  /** Its track on the plan, in metres: from the jamb that it shuts against, round any curve, to the end of its pocket. */
  track: readonly XY[]
  /** From and to along the track, in metres, when it is shut, and when it is folded away. */
  shut: readonly number[]
  folded: readonly number[]
  /** The height that it stands at, and how far it goes up from there. */
  foot: number
  height: number
  panels: number
  /** How far its folds stand out to one side of the other when it is shut. */
  fold?: number
  /** The middle of each thin bar across the panels, over its foot. */
  bars?: readonly number[]
  /** The rail along the foot of the panels and along their top. */
  rail?: number
  /** Posts that are wider, counted from the jamb. The first one always is. */
  wide?: readonly number[]
}
export type GatePart = 'frame' | 'pane'
export interface GateFace {
  part: GatePart
  /** Four corners in order. */
  corners: GatePoint[]
  /** Out of the post or rail that it belongs to. A pane is seen from both sides. */
  normal: GatePoint
}

/** Metres: half a post, half a wide one, half the thickness of a rail, half a bar's height, and under its foot. */
const [POST, WIDE, THICK, BAR, GAP] = [0.016, 0.035, 0.014, 0.012, 0.015]
const FOLD = 0.05
const RAIL = 0.1

/** How long the track is. */
export const trackLength = (track: readonly XY[]) =>
  track.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - track[i][0], y - track[i][1]), 0)

/** A place so far along the track, and the way it runs there. */
function along(track: readonly XY[], far: number) {
  let left = far
  for (let i = 1; ; i++) {
    const [[ax, ay], [bx, by]] = [track[i - 1], track[i]]
    const run = Math.hypot(bx - ax, by - ay)
    if (left <= run || i === track.length - 1) {
      const way = [(bx - ax) / run, (by - ay) / run]
      return { at: [ax + way[0] * left, ay + way[1] * left], way }
    }
    left -= run
  }
}

/** The posts on the plan, from the jamb on. `open` is 0 for shut and 1 for folded away. */
export function gatePosts({ track, shut, folded, panels, fold = FOLD }: FoldingGate, open: number) {
  const mix = (k: 0 | 1, by: number) => shut[k] + (folded[k] - shut[k]) * by
  const [from, to] = [mix(0, open), mix(1, open)]
  // A panel keeps its width, so the closer its posts come along the track, the further they stand to its sides.
  const width = Math.hypot((shut[1] - shut[0]) / panels, fold)
  const step = (to - from) / panels
  const out = Math.sqrt(Math.max(0, width * width - step * step)) / 2
  return Array.from({ length: panels + 1 }, (_, i) => {
    const { at, way } = along(track, from + step * i)
    const side = i % 2 ? out : -out
    return { at: [at[0] - way[1] * side, at[1] + way[0] * side], way }
  })
}

/** Its faces: four for each post, and for each panel a pane and three for each rail and bar. */
export function gateFaces(gate: FoldingGate, open = 0): GateFace[] {
  const { foot, height, bars = [], rail = RAIL, wide = [] } = gate
  const posts = gatePosts(gate, open)
  const faces: GateFace[] = []
  const put = (part: GatePart, corners: GatePoint[], normal: GatePoint) => faces.push({ part, corners, normal })
  const [low, high] = [foot + GAP, foot + height]
  posts.forEach(({ at: [x, y], way: [dx, dy] }, i) => {
    const half = i === 0 || wide.includes(i) ? WIDE : POST
    const ring = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([a, b]) => [x + half * (a * dx - b * dy), y + half * (a * dy + b * dx)])
    const ways: XY[] = [
      [dy, -dx],
      [dx, dy],
      [-dy, dx],
      [-dx, -dy],
    ]
    ring.forEach(([ax, ay], k) => {
      const [bx, by] = ring[(k + 1) % 4]
      put(
        'frame',
        [
          [ax, ay, low],
          [bx, by, low],
          [bx, by, high],
          [ax, ay, high],
        ],
        [ways[k][0], ways[k][1], 0],
      )
    })
  })
  const levels = [[low, low + rail], ...bars.map((h) => [foot + h - BAR, foot + h + BAR]), [high - rail, high]]
  for (const [i, { at: b }] of posts.slice(1).entries()) {
    const a = posts[i].at
    const run = Math.hypot(b[0] - a[0], b[1] - a[1])
    const [nx, ny] = [-(b[1] - a[1]) / run, (b[0] - a[0]) / run]
    const upright = (by: number, h0: number, h1: number): GatePoint[] => [
      [a[0] + by * nx, a[1] + by * ny, h0],
      [b[0] + by * nx, b[1] + by * ny, h0],
      [b[0] + by * nx, b[1] + by * ny, h1],
      [a[0] + by * nx, a[1] + by * ny, h1],
    ]
    put('pane', upright(0, low + rail, high - rail), [nx, ny, 0])
    for (const [h0, h1] of levels) {
      put('frame', upright(THICK, h0, h1), [nx, ny, 0])
      put('frame', upright(-THICK, h0, h1), [-nx, -ny, 0])
      const [near, far] = [upright(-THICK, h1, h1), upright(THICK, h1, h1)]
      put('frame', [near[0], near[1], far[1], far[0]], [0, 0, 1])
    }
  }
  return faces
}

/** Seconds from shut to folded away. */
export const GATE_SECONDS = 3
/** How a gate goes from where it is to where it is wanted, by the clock that it is asked with, in milliseconds. */
export function gateMotion(at = 0) {
  let [from, to, start] = [at, at, 0]
  const now = (time: number) => {
    const share = Math.min(1, Math.max(0, (time - start) / (1000 * GATE_SECONDS * Math.abs(to - from) || 1)))
    // Slow to start and to stop, as something heavy on wheels.
    return from + (to - from) * share * share * (3 - 2 * share)
  }
  return {
    now,
    /** Whether it is still on its way. */
    moving: (time: number) => now(time) !== to,
    /** `soon` has it there at once, for who asks for less motion. */
    toward(next: number, time: number, soon = false) {
      if (next === to && !soon) return
      from = soon ? next : now(time)
      to = next
      start = time
    },
  }
}
