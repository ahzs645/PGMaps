/**
 * How far the upper plaza between Buildings 04 and 08 stands over the main deck, for the lines drawn on it. The
 * paving itself, with its steps, ramps and landing, is `08-upper-plaza` in `outside/north-plaza.json`.
 */
import { holds } from './shellSurfaces'
import type { XY } from './walking'

/** Metres that the plaza north of the steps is over the deck, and the landing at door 04-260. */
export const PLAZA_RISE = 0.5
export const LANDING_RISE = 0.43

/** The west end of the steps' foot, on the drawing's plan, and the way they climb. */
const foot: XY = [-11.32, -35.34]
const up: XY = [-0.3172, -0.9484]
/** The steps' four rises take up this much, and a line over their noses begins one tread before them. */
const RUN = 1.05
const TREAD = 0.35
/** The railing over the lower court, which the plaza ends at: its corner, and how it runs east from there. */
const corner: XY = [-5.05, -47.88]
const RAIL = -0.2932

/** The middle of both ramps from foot to head, evenly spaced. */
const ramps = [
  {
    rise: PLAZA_RISE,
    line: [
      [-10.45, -29.26],
      [-11.75, -30.02],
      [-12.78, -31.13],
      [-13.53, -32.45],
      [-13.92, -33.91],
      [-13.71, -35.4],
      [-12.97, -36.71],
    ],
  },
  {
    rise: LANDING_RISE,
    line: [
      [-17, -2.89],
      [-16.27, -4.26],
      [-15.73, -5.71],
      [-15.47, -7.24],
      [-15.47, -8.77],
    ],
  },
]
/** Metres to either side of its middle that a ramp reaches. */
const HALF = 0.85
const landing = [
  [-13.7, -11.75],
  [-8.35, -10.78],
  [-9.45, -6.7],
  [-12.6, -7.42],
  [-12.86, -8.7],
  [-17.18, -8.8],
  [-16.45, -12.43],
]

/** How high a ramp is at a place, or undefined off it. The outside of a bend belongs to the nearest piece. */
function onRamp({ rise, line }: (typeof ramps)[number], [x, z]: XY) {
  const pieces = line.length - 1
  let near = HALF
  let height: number | undefined
  for (let i = 0; i < pieces; i++) {
    const [[ax, az], [bx, bz]] = [line[i], line[i + 1]]
    const [dx, dz] = [bx - ax, bz - az]
    const along = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)
    if ((i === 0 && along < 0) || (i === pieces - 1 && along > 1)) continue
    const t = Math.max(0, Math.min(1, along))
    const far = Math.hypot(x - ax - t * dx, z - az - t * dz)
    if (far > near) continue
    near = far
    height = (rise * (i + t)) / pieces
  }
  return height
}

export function plazaRise([x, z]: XY): number {
  for (const ramp of ramps) {
    const height = onRamp(ramp, [x, z])
    if (height !== undefined) return height
  }
  if (holds(landing, x, z)) return LANDING_RISE
  if (x > -2 && z > corner[1] + RAIL * (x - corner[0])) return 0
  const past = (x - foot[0]) * up[0] + (z - foot[1]) * up[1]
  return PLAZA_RISE * Math.max(0, Math.min(1, (past + TREAD) / (RUN + TREAD)))
}

/** A line on the deck with its height over it, and a corner wherever the plaza changes that. */
export function overPlaza(line: readonly XY[]): [number, number, number][] {
  const out: [number, number, number][] = []
  line.forEach((to, i) => {
    const from = line[i - 1]
    if (from) {
      const pieces = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 0.25)
      const between = Array.from({ length: pieces + 1 }, (_, k): [number, number, number] => {
        const at: XY = [from[0] + ((to[0] - from[0]) * k) / pieces, from[1] + ((to[1] - from[1]) * k) / pieces]
        return [...at, plazaRise(at)]
      })
      for (let k = 1; k < pieces; k++)
        if (Math.abs(between[k - 1][2] + between[k + 1][2] - 2 * between[k][2]) > 1e-3) out.push(between[k])
    }
    out.push([...to, plazaRise(to)])
  })
  return out
}
