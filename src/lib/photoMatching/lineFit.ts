/**
 * How well the lines of a model lie on the edges of a photo, and the camera near a given one that lays them there best.
 *
 * Written for PGMaps from published methods; no other project's code was opened for it:
 * - each point of a line looks along its own normal for the edge it belongs to: Harris and Stennett, "RAPID, a video
 *   rate object tracker", BMVC 1990; Drummond and Cipolla, "Real-time visual tracking of complex structures",
 *   PAMI 24(7), 2002;
 * - a photo's edges are kept apart by direction, each with the distance to the nearest: Liu et al., "Fast directional
 *   chamfer matching", CVPR 2010. A line is then held only against edges that run as it does.
 *
 * In the local metres of `surfaceProjection.ts`. Free of DOM and network access.
 */
import { imageEdges } from './facade'
import type { DrawnFeature } from './photoDraw'
import type { Pixels } from './skylineFit'
import { surfaceCamera, type SurfaceCamera, type Vec3 } from './surfaceProjection'

const RAD = Math.PI / 180
/** Directions that edges are kept apart in: one every 15°. */
const TURNS = 12
/** How strong an edge has to be, 0 to 1, and how many of the pixels along it have to be of it too. */
const STRONG = 0.3
const ALONG = [-7, -6, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6, 7]
const CONTINUES = 11
/** Pixels past which a distance no longer counts. */
const FAR = 60

export interface PhotoEdges {
  width: number
  height: number
  /** For each direction, how far each pixel is from the nearest edge that runs so. */
  far: Float32Array[]
}

/** Two passes over the picture, each pixel from its neighbours: Borgefors, CVGIP 34(3), 1986. */
function spread(far: Float32Array, w: number, h: number) {
  const diagonal = Math.SQRT2
  for (let y = 1; y < h; y++)
    for (let x = 1, i = y * w + 1; x < w - 1; x++, i++)
      far[i] = Math.min(far[i], far[i - 1] + 1, far[i - w] + 1, far[i - w - 1] + diagonal, far[i - w + 1] + diagonal)
  for (let y = h - 2; y >= 0; y--)
    for (let x = w - 2, i = y * w + x; x > 0; x--, i--)
      far[i] = Math.min(far[i], far[i + 1] + 1, far[i + w] + 1, far[i + w + 1] + diagonal, far[i + w - 1] + diagonal)
}

/** The photo's edges. Leaves, snow and gravel have many that go on for a pixel or two: those are left out. */
export function photoEdges(pixels: Pixels): PhotoEdges {
  const { width: w, height: h } = pixels
  const { strength } = imageEdges(pixels)
  const far = Array.from({ length: TURNS }, (_, turn) => {
    const angle = (turn * Math.PI) / TURNS
    const [nx, ny] = [Math.cos(angle), Math.sin(angle)]
    const own = new Float32Array(w * h)
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) own[y * w + x] = strength(x + 0.5, y + 0.5, nx, ny)
    const at = (x: number, y: number) =>
      x < 0 || y < 0 || x >= w || y >= h ? 0 : own[Math.floor(y) * w + Math.floor(x)]
    const out = new Float32Array(w * h).fill(FAR)
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const here = own[y * w + x]
        if (here < STRONG) continue
        const [cx, cy] = [x + 0.5, y + 0.5]
        if (at(cx + nx, cy + ny) > here || at(cx - nx, cy - ny) > here) continue
        let runs = 0
        for (const t of ALONG) {
          const [px, py] = [cx - ny * t, cy + nx * t]
          if (Math.max(at(px, py), at(px + nx, py + ny), at(px - nx, py - ny)) >= STRONG) runs++
        }
        if (runs >= CONTINUES) out[y * w + x] = 0
      }
    return out
  })
  // One that runs between two directions is of both.
  const both = far.map((own, turn) => {
    const next = far[(turn + 1) % TURNS]
    const before = far[(turn + TURNS - 1) % TURNS]
    return own.map((d, i) => Math.min(d, next[i], before[i]))
  })
  for (const own of both) spread(own, w, h)
  return { width: w, height: h, far: both }
}

const turnOf = (nx: number, ny: number) => {
  const turn = Math.round((Math.atan2(ny, nx) * TURNS) / Math.PI)
  return ((turn % TURNS) + TURNS) % TURNS
}
/** Between the middles of four pixels, so that a small movement shows. */
function between(own: Float32Array, width: number, height: number, x: number, y: number) {
  const [u, v] = [Math.min(width - 1.001, Math.max(0, x - 0.5)), Math.min(height - 1.001, Math.max(0, y - 0.5))]
  const [i, j] = [Math.floor(u), Math.floor(v)]
  const [s, t] = [u - i, v - j]
  const k = j * width + i
  return (own[k] * (1 - s) + own[k + 1] * s) * (1 - t) + (own[k + width] * (1 - s) + own[k + width + 1] * s) * t
}
/** Pixels from the nearest edge that runs across the normal, or nothing outside the picture. */
export function offEdge({ width, height, far }: PhotoEdges, x: number, y: number, nx: number, ny: number) {
  if (!(x >= 0 && y >= 0 && x < width && y < height)) return
  return between(far[turnOf(nx, ny)], width, height, x, y)
}

/** A point of a line of the model that the photo's camera sees, with its place. */
export interface LinePoint {
  at: Vec3
  x: number
  y: number
  /** Across the line, on the picture. */
  nx: number
  ny: number
  layer: string
}

/**
 * Points every so many pixels along the lines in sight, as they were made for drawing. `distance` is how far each pixel
 * sees, which gives a point its place again.
 */
export function pointsOnLines(
  drawn: readonly Pick<DrawnFeature, 'paths'>[],
  view: SurfaceCamera,
  distance: Float32Array,
  step = 6,
): LinePoint[] {
  const { width, height, focalPx } = view.pose
  const camera = surfaceCamera(view)
  const [cx, cy] = camera.pixel([0, 0, 1])
  const out: LinePoint[] = []
  for (const { paths } of drawn)
    for (const part of paths.visibleParts) {
      let gone = step / 2
      for (let i = 1; i < part.length; i++) {
        const [[ax, ay], [bx, by]] = [part[i - 1], part[i]]
        const run = Math.hypot(bx - ax, by - ay)
        if (run < 1e-6) continue
        const [nx, ny] = [(ay - by) / run, (bx - ax) / run]
        for (; gone <= run; gone += step) {
          const [x, y] = [ax + ((bx - ax) * gone) / run, ay + ((by - ay) * gone) / run]
          if (!(x >= 0 && y >= 0 && x < width && y < height)) continue
          // The nearest thing about it: a line is on the edge of what is nearer, and what is behind is farther.
          let near = Infinity
          for (const [dx, dy] of [
            [0, 0],
            [nx, ny],
            [-nx, -ny],
          ]) {
            const [u, v] = [Math.floor(x + dx), Math.floor(y + dy)]
            if (u >= 0 && v >= 0 && u < width && v < height) near = Math.min(near, distance[v * width + u] || Infinity)
          }
          if (!Number.isFinite(near)) continue
          const depth = near / Math.hypot(1, (x - cx) / focalPx, (y - cy) / focalPx)
          out.push({ at: camera.point(x, y, depth), x, y, nx, ny, layer: paths.layer })
        }
        gone -= run
      }
    }
  return out
}

/** Shares of the longer side: this near an edge a line lies on it, and this near it is a little off. */
const ON = 0.007
const NEAR = 0.025
export type Lies = 'on' | 'near' | 'off'
const longer = ({ width, height }: { width: number; height: number }) => Math.max(width, height)
export function liesOf(edges: PhotoEdges, { x, y, nx, ny }: Pick<LinePoint, 'x' | 'y' | 'nx' | 'ny'>): Lies {
  const off = offEdge(edges, x, y, nx, ny) ?? FAR
  return off <= ON * longer(edges) ? 'on' : off <= NEAR * longer(edges) ? 'near' : 'off'
}

/** Metres and degrees that a camera is moved by. */
export type Move = readonly [
  east: number,
  up: number,
  south: number,
  bearing: number,
  pitch: number,
  roll: number,
  hfov: number,
]
const STILL: Move = [0, 0, 0, 0, 0, 0, 0]
/** What each is likely out by. Farther than that costs. */
const LIKELY: Move = [0.6, 0.2, 0.6, 4, 2.5, 1.2, 1]
/** The most it is ever moved, in the same. */
const MOST = 3
const PULL = 0.012

export function movedBy({ eye, pose }: SurfaceCamera, move: Move): SurfaceCamera {
  const [east, up, south, bearing, pitch, roll, hfov] = move
  const lens = 2 * Math.atan(pose.width / 2 / pose.focalPx) + hfov * RAD
  return {
    eye: [eye[0] + east, eye[1] + up, eye[2] + south],
    pose: {
      ...pose,
      bearing: pose.bearing + bearing,
      pitch: pose.pitch + pitch,
      roll: pose.roll + roll,
      focalPx: pose.width / 2 / Math.tan(lens / 2),
    },
  }
}

/** Pixels to each side, as a share of the longer side, over which it is told how much of a place is edges anyway. */
const ABOUT = 0.045
/**
 * How well a line that runs a given way does at each pixel, less how well it does all about there. So a line is not
 * drawn to brick, blinds and branches, where it finds an edge wherever it is put.
 */
function worth({ width: w, height: h, far }: PhotoEdges, reach: number) {
  const r = Math.round(ABOUT * Math.max(w, h))
  const sums = new Float64Array((w + 1) * (h + 1))
  return far.map((own) => {
    const out = new Float32Array(w * h)
    for (let y = 0; y < h; y++) {
      let row = 0
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        row += out[i] = Math.max(0, 1 - own[i] / reach)
        sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + row
      }
    }
    for (let y = 0; y < h; y++) {
      const [top, foot] = [Math.max(0, y - r) * (w + 1), Math.min(h, y + r + 1) * (w + 1)]
      for (let x = 0; x < w; x++) {
        const [left, right] = [Math.max(0, x - r), Math.min(w, x + r + 1)]
        const about = sums[foot + right] - sums[foot + left] - sums[top + right] + sums[top + left]
        out[y * w + x] -= (about * (w + 1)) / ((foot - top) * (right - left))
      }
    }
    return out
  })
}

const sum = (a: Move, b: Move) => a.map((one, i) => one + b[i]) as unknown as Move
/** How well the points lie on edges, 0 to 1, less a little for how far the camera went. */
function scorer(
  { width, height }: PhotoEdges,
  value: readonly Float32Array[],
  from: SurfaceCamera,
  points: readonly LinePoint[],
  gone: Move,
) {
  return (move: Move) => {
    const { transform, pixel } = surfaceCamera(movedBy(from, move))
    const turn = move[5] * RAD
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
    let score = 0
    for (const { at, nx, ny } of points) {
      const seen = transform(...at)
      if (seen[2] < 0.1) continue
      const [x, y] = pixel(seen)
      // The picture turns against the camera.
      if (x >= 0 && y >= 0 && x < width && y < height)
        score += between(value[turnOf(nx * cos + ny * sin, ny * cos - nx * sin)], width, height, x, y)
    }
    let cost = 0
    for (let i = 0; i < move.length; i++) {
      const share = (gone[i] + move[i]) / LIKELY[i]
      if (Math.abs(share) > MOST) return -1
      cost += share * share
    }
    return score / Math.max(1, points.length) - PULL * cost
  }
}

/** Steps along each unknown that shrink while none of them is better. */
function climb(score: (move: Move) => number, start: Move, steps: Move, times: number) {
  let best = { move: start, value: score(start) }
  let size = 1
  for (let k = 0; k < times; k++) {
    const before = best
    for (let i = 0; i < start.length; i++)
      for (const side of [1, -1]) {
        const move = best.move.map((one, j) => (j === i ? one + side * size * steps[i] : one)) as unknown as Move
        const value = score(move)
        if (value > best.value) best = { move, value }
      }
    if (best === before) {
      size /= 2
      if (size < 0.03) break
    } else {
      // Once more the same way: a move and a turn often go together.
      const further = best.move.map((one, j) => 2 * one - before.move[j]) as unknown as Move
      const value = score(further)
      if (value > best.value) best = { move: further, value }
    }
  }
  return best
}

/** Degrees that are tried to each side, and between two tries. */
const LOOK = { bearing: 8, pitch: 4, every: 0.5 }
/** Points that are enough to tell roughly, and well. */
const ROUGHLY = 350
const WELL = 1500
/** Fewer than these say nothing. */
const LEAST = 40
/** How many of the best cameras are gone into, and how many of those to the end. */
const TRIES = 6
const LAST = 3
/** Shares of the longer side from which an edge draws a line: first, and in the end. */
const DRAWS = [0.03, 0.015, 0.008]
const STEPS: Move = [0.3, 0.1, 0.3, 0.5, 0.5, 0.5, 0.4]
/** Degrees between two cameras that look elsewhere. */
const ELSEWHERE = 1.5
/** By how much a camera that looks elsewhere has to beat the one next to the start, which is somewhere near, to be taken. */
const TAKEN = 0.05
/**
 * And the best has to beat all others by, to be clear. On 95 photos of the campus, each fitted from its own camera and
 * from one some 2° and 0.5 m off, the two ends were 0.7° apart where the lead was over this, and 2.4° where it was not.
 */
const CLEAR = 0.1

export interface LineFit {
  move: Move
  /** Shares of the points that lie on an edge, before and after. */
  before: number
  after: number
  /** No camera that looks elsewhere does about as well. Without that it may be another one. */
  clear: boolean
}

const shareOn = (edges: PhotoEdges, points: readonly LinePoint[]) =>
  points.filter((point) => liesOf(edges, point) === 'on').length / Math.max(1, points.length)
const some = (points: readonly LinePoint[], most: number) =>
  points.length <= most
    ? points
    : Array.from({ length: most }, (_, i) => points[Math.floor((i * points.length) / most)])
const turnBetween = (a: Move, b: Move) => Math.hypot(a[3] - b[3], a[4] - b[4])

/**
 * The camera near `start` whose lines lie best on the photo's edges, or none where too few lines are in sight. `see`
 * gives the points that a camera has in sight: it is asked again as the camera moves, as other lines come into view.
 * `pause` lets the page go on between two parts of the work, and may throw to end it.
 */
export async function fitToLines(
  edges: PhotoEdges,
  start: SurfaceCamera,
  see: (view: SurfaceCamera) => readonly LinePoint[],
  pause: () => Promise<void> = async () => undefined,
): Promise<LineFit | undefined> {
  const first = see(start)
  if (first.length < LEAST) return
  const values = DRAWS.map((reach) => worth(edges, reach * longer(edges)))
  await pause()
  const roughly = scorer(edges, values[0], start, some(first, ROUGHLY), STILL)
  const tries: { move: Move; value: number }[] = []
  for (let bearing = -LOOK.bearing; bearing <= LOOK.bearing; bearing += LOOK.every)
    for (let pitch = -LOOK.pitch; pitch <= LOOK.pitch; pitch += LOOK.every) {
      const move: Move = [0, 0, 0, bearing, pitch, 0, 0]
      tries.push({ move, value: roughly(move) })
    }
  tries.sort((a, b) => b.value - a.value)
  const apart: Move[] = [STILL]
  for (const { move } of tries) {
    if (apart.length > TRIES) break
    if (apart.every((other) => turnBetween(move, other) >= ELSEWHERE)) apart.push(move)
  }
  /** Goes on from a camera with what it has in sight itself. */
  const further = (gone: Move, value: readonly Float32Array[], most: number) => {
    const view = movedBy(start, gone)
    const points = see(view)
    if (points.length < LEAST) return { move: gone, value: -1 }
    const { move, value: got } = climb(scorer(edges, value, view, some(points, most), gone), STILL, STEPS, 30)
    return { move: sum(gone, move), value: got }
  }
  const candidates: { move: Move; value: number }[] = []
  for (const move of apart) {
    candidates.push(further(climb(roughly, move, STEPS, 20).move, values[0], ROUGHLY))
    await pause()
  }
  const [near, ...others] = candidates
  const ends = [further(near.move, values[1], WELL)]
  await pause()
  for (const { move } of others.sort((a, b) => b.value - a.value)) {
    if (ends.length === LAST) break
    if (ends.some((other) => turnBetween(move, other.move) < ELSEWHERE / 3)) continue
    ends.push(further(move, values[1], WELL))
    await pause()
  }
  // The start is somewhere near, so another way to look has to be better by something.
  const best = ends.reduce((a, b) => (b.value > a.value + (a === ends[0] ? TAKEN : 0) ? b : a))
  if (best.value <= 0) return
  const other = Math.max(0, ...ends.flatMap((one) => (turnBetween(one.move, best.move) < ELSEWHERE ? [] : [one.value])))
  const { move } = further(best.move, values[2], WELL)
  return {
    move,
    before: shareOn(edges, first),
    after: shareOn(edges, see(movedBy(start, move))),
    clear: best.value >= other + CLEAR,
  }
}
