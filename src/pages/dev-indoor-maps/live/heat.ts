/**
 * A colour that runs smoothly over a floor. Readings at rooms are blended on a grid of the floor, and every corner of
 * the drawing's own floor and room tops takes its colour from there. Walls do not stop it. No DOM and no map.
 */
import type { FloorScene } from '../mapFloors'
import { drawingColours } from '../presentation'
import { shownBytes } from './roomFill'

export interface HeatSample {
  at: readonly number[]
  value: number
}
export interface HeatRamp {
  /** Values, rising, with the colour of each. Between two the colours blend. */
  stops: readonly { value: number; colour: string }[]
  /** `mean` for a reading such as a temperature, `sum` for a count, as so many in a circle of `reach` metres. */
  blend: 'mean' | 'sum'
  reach: number
}
const CELL = 2.5
const LONGEST = 3.2
/** In metres, over the drawing's own surface. */
const OVER = 0.03

export function heatField(samples: readonly HeatSample[], { blend, reach }: Pick<HeatRamp, 'blend' | 'reach'>) {
  const [xs, zs] = [0, 1].map((k) => samples.map(({ at }) => at[k]))
  const edge = 3 * reach
  const [x0, z0] = [xs, zs].map((v) => Math.min(...v, 0) - edge)
  const [across, down] = [xs, zs].map((v, k) => Math.ceil((Math.max(...v, 0) + edge - [x0, z0][k]) / CELL) + 1)
  const sum = new Float32Array(across * down)
  const weight = new Float32Array(across * down)
  for (const { at, value } of samples) {
    const [i0, i1] = [at[0] - edge, at[0] + edge].map((x) => Math.round((x - x0) / CELL))
    const [j0, j1] = [at[1] - edge, at[1] + edge].map((z) => Math.round((z - z0) / CELL))
    for (let j = Math.max(0, j0); j <= Math.min(down - 1, j1); j++)
      for (let i = Math.max(0, i0); i <= Math.min(across - 1, i1); i++) {
        const far = ((x0 + i * CELL - at[0]) ** 2 + (z0 + j * CELL - at[1]) ** 2) / (2 * reach * reach)
        const w = Math.exp(-far)
        sum[j * across + i] += w * value
        weight[j * across + i] += w
      }
  }
  const mean = samples.reduce((a, { value }) => a + value, 0) / (samples.length || 1)
  // Far from any reading, a mean goes to the floor's own.
  const read = (n: number) => (blend === 'sum' ? sum[n] : (sum[n] + 0.02 * mean) / (weight[n] + 0.02))
  return (x: number, z: number) => {
    const u = Math.min(across - 1.001, Math.max(0, (x - x0) / CELL))
    const v = Math.min(down - 1.001, Math.max(0, (z - z0) / CELL))
    const [i, j] = [Math.floor(u), Math.floor(v)]
    const [s, t] = [u - i, v - j]
    const n = j * across + i
    return (1 - t) * ((1 - s) * read(n) + s * read(n + 1)) + t * ((1 - s) * read(n + across) + s * read(n + across + 1))
  }
}

export function heatColour(stops: HeatRamp['stops']) {
  const list = stops.map(({ value, colour }) => ({
    value,
    rgb: [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16) / 255),
  }))
  return (value: number): readonly number[] => {
    const next = list.findIndex((stop) => stop.value > value)
    if (next === 0) return list[0].rgb
    if (next < 0) return list[list.length - 1].rgb
    const [a, b] = [list[next - 1], list[next]]
    const share = (value - a.value) / (b.value - a.value)
    return a.rgb.map((c, i) => c + share * (b.rgb[i] - c))
  }
}

interface Surface {
  /** Corners in the frame's own units, three to a triangle. */
  corners: Float32Array
  /** The same corners in the floor's metres. */
  plan: Float32Array
}
const surfaces = new WeakMap<FloorScene, Surface>()
/** The level parts of a plain drawing that are a hallway or the top of a room, in pieces small enough to shade. */
function surfaceOf(scene: FloorScene, dark: boolean): Surface {
  const known = surfaces.get(scene)
  if (known) return known
  const { positions: p, colours, indices, depth = 0, plain, frame } = scene
  const code = (list: Uint8Array, i: number) => (list[i] << 16) | (list[i + 1] << 8) | list[i + 2]
  const wanted = shownBytes([drawingColours.walkway, drawingColours.rooms.other], dark)
  const takes = new Set([code(wanted, 0), code(wanted, 3)])
  const corners: number[] = []
  const longest = LONGEST * frame.metre
  const cut = (a: readonly number[], b: readonly number[], c: readonly number[]) => {
    const sides = [
      [a, b, c],
      [b, c, a],
      [c, a, b],
    ].map(([u, v, w]) => ({ u, v, w, long: Math.hypot(u[0] - v[0], u[1] - v[1]) }))
    const { u, v, w, long } = sides.reduce((x, y) => (y.long > x.long ? y : x))
    if (long <= longest) {
      corners.push(...a, ...b, ...c)
      return
    }
    const middle = [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2, u[2]]
    cut(u, middle, w)
    cut(middle, v, w)
  }
  const lift = OVER * frame.metre
  for (let i = depth; i < plain; i += 3) {
    const [a, b, c] = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
    if (!takes.has(code(colours, a))) continue
    const level = Math.max(p[a + 2], p[b + 2], p[c + 2]) - Math.min(p[a + 2], p[b + 2], p[c + 2])
    if (level > 0.02 * frame.metre) continue
    const area = (p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[c] - p[a]) * (p[b + 1] - p[a + 1])
    if (Math.abs(area) < 1e-4 * frame.metre ** 2) continue
    const [q, r, s] = [a, b, c].map((n) => [p[n], p[n + 1], p[a + 2] + lift])
    cut(q, r, s)
  }
  // The plan's metres are a turn and a scale of the frame's units.
  const [ox, oy] = frame.put(0, 0, 0)
  const [ax, ay] = frame.put(1, 0, 0).map((v, k) => v - [ox, oy, 0][k])
  const [bx, by] = frame.put(0, 1, 0).map((v, k) => v - [ox, oy, 0][k])
  const turn = ax * by - ay * bx
  const plan = new Float32Array((corners.length / 3) * 2)
  for (let i = 0; i < corners.length; i += 3) {
    const [x, y] = [corners[i] - ox, corners[i + 1] - oy]
    plan[(i / 3) * 2] = (x * by - y * bx) / turn
    plan[(i / 3) * 2 + 1] = (ax * y - ay * x) / turn
  }
  const made = { corners: new Float32Array(corners), plan }
  surfaces.set(scene, made)
  return made
}

/** Position and colour for each corner, as `floorMesh` draws what stands on a floor. */
export function heatFill(scene: FloorScene, samples: readonly HeatSample[], ramp: HeatRamp, dark: boolean) {
  const { corners, plan } = surfaceOf(scene, dark)
  const [value, colour] = [heatField(samples, ramp), heatColour(ramp.stops)]
  const out = new Float32Array(corners.length * 2)
  for (let i = 0; i < corners.length / 3; i++) {
    out.set(corners.subarray(3 * i, 3 * i + 3), 6 * i)
    out.set(colour(value(plan[2 * i], plan[2 * i + 1])), 6 * i + 3)
  }
  return out
}
