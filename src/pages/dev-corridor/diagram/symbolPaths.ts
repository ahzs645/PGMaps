import type { Outline, XY } from '../city/sceneData'
import type { Kind } from './model'

/** Unit footprints, facing local north. Each face has an outer ring followed by optional holes.
 * The same outlines drive the 3D extrusion, flat plan and library thumbnails. */
const tau = Math.PI * 2
const steps = (n: number, sample: (t: number) => XY) => Array.from({ length: n + 1 }, (_, i) => sample(i / n))
const polar = (a: number, r: number): XY => [Math.sin(a) * r, -Math.cos(a) * r]
const circle = (r: number) => steps(48, (t) => polar(t * tau, r)).slice(0, -1)
const hollow = (r: number, width: number): Outline => [circle(r), circle(r - width)]
const flat = (ring: XY[]): Outline[] => [[ring]]
const rectangle = (x: number, z: number, w: number, d: number): Outline => [
  [
    [x, z],
    [x + w, z],
    [x + w, z + d],
    [x, z + d],
  ],
]

const arrow: XY[] = [
  [-0.13, 0.5],
  [0.13, 0.5],
  [0.13, -0.15],
  [0.5, -0.15],
  [0, -0.5],
  [-0.5, -0.15],
  [-0.13, -0.15],
]
const wind = [-1, 0, 1].map((i): Outline => [arrow.map(([x, z]) => [x * 0.34 + 0.4 * i, z * (i ? 0.78 : 1)])])
const streams = [-1, 0, 1].map((i): Outline => {
  const length = 1 - Math.abs(i) * 0.14
  function at(t: number, shift: number): XY {
    return [i * 0.33 + Math.sin(t * tau) * 0.14 + shift, 0.5 - length * t]
  }
  const side = (k: number) => steps(26, (t) => at(0.8 * t, k * (0.006 + 0.044 * t)))
  return [[...side(-1), at(0.8, -0.134), at(1, 0), at(0.8, 0.134), ...side(1).reverse()]]
})
const vortex = Array.from({ length: 7 }, (_, i): Outline => {
  const edge = (k: number) =>
    steps(28, (t) => polar(t * 2.35 + (i * tau) / 7 + k * (0.02 + 0.19 * Math.sin(t * Math.PI)), 0.079 + 0.42 * t))
  return [[...edge(1), ...edge(-1).reverse()]]
})
const rain = [-1, 0, 1].map((i): Outline => {
  const lower = steps(16, (t) => [0.14 * Math.cos(t * Math.PI), 0.14 * Math.sin(t * Math.PI)])
  const drop: XY[] = [[0, -0.33], ...lower]
  return [drop.map(([x, z]): XY => [x + i * 0.36, z + (i ? -0.15 : 0.15)])]
})
const cloud: XY[] = [
  ...steps(16, (t) => [-0.31 - 0.19 * Math.sin(t * Math.PI), 0.1 + 0.19 * Math.cos(t * Math.PI)]),
  ...steps(24, (t) => [-0.045 - 0.265 * Math.cos(t * Math.PI), -0.09 - 0.265 * Math.sin(t * Math.PI)]),
  ...steps(18, (t) => [0.28 + 0.22 * Math.sin(t * Math.PI), 0.07 - 0.22 * Math.cos(t * Math.PI)]),
]
const shapes: Partial<Record<Kind, Outline[]>> = {
  arrow: flat(arrow),
  doubleArrow: flat([
    [0, -0.5],
    [0.5, -0.21],
    [0.13, -0.21],
    [0.13, 0.21],
    [0.5, 0.21],
    [0, 0.5],
    [-0.5, 0.21],
    [-0.13, 0.21],
    [-0.13, -0.21],
    [-0.5, -0.21],
  ]),
  turn: flat([
    [-0.5, 0.5],
    [-0.5, -0.29],
    [0.12, -0.29],
    [0.12, -0.5],
    [0.5, -0.19],
    [0.12, 0.12],
    [0.12, -0.09],
    [-0.3, -0.09],
    [-0.3, 0.5],
  ]),
  dashedArrow: [
    [
      [
        [0, -0.5],
        [0.5, -0.18],
        [0.106, -0.18],
        [0.106, -0.09],
        [-0.106, -0.09],
        [-0.106, -0.18],
        [-0.5, -0.18],
      ],
    ],
    ...[0, 1, 2].map((i) => rectangle(-0.106, -0.02 + i * 0.2, 0.212, 0.12)),
  ],
  viewCone: flat([[0, 0], ...steps(28, (t) => polar((t - 0.5) * 1.22, 1))]),
  wind,
  stream: streams,
  swirl: vortex,
  storm: flat([
    [0, -0.5],
    [0.5, -0.5],
    [0.15, -0.1],
    [0.5, -0.1],
    [-0.28, 0.5],
    [-0.06, 0.05],
    [-0.5, 0.05],
  ]),
  compass: flat([
    [0, -0.5],
    [0.45, 0.5],
    [0, 0.23],
    [-0.45, 0.5],
  ]),
  rose: flat(Array.from({ length: 16 }, (_, i) => polar((i * tau) / 16, i % 2 ? 0.104 : i % 4 ? 0.28 : 0.5))),
  target: [
    hollow(0.31, 0.042),
    [circle(0.073)],
    rectangle(-0.024, -0.5, 0.048, 0.15),
    rectangle(-0.024, 0.35, 0.048, 0.15),
    rectangle(-0.5, -0.024, 0.15, 0.048),
    rectangle(0.35, -0.024, 0.15, 0.048),
  ],
  ripples: [hollow(0.5, 0.018), hollow(0.35, 0.032), hollow(0.2, 0.045), [circle(0.07)]],
  cloud: flat(cloud),
  rain,
}

function fit(shapes: Outline[]) {
  const points = shapes.flat(2)
  const xs = points.map(([x]) => x)
  const zs = points.map(([, z]) => z)
  const left = Math.min(...xs),
    top = Math.min(...zs)
  const w = Math.max(...xs) - left,
    d = Math.max(...zs) - top
  return shapes.map((face) => face.map((ring) => ring.map(([x, z]): XY => [(x - left) / w - 0.5, (z - top) / d - 0.5])))
}

const symbols = new Map(Object.entries(shapes).map(([kind, faces]) => [kind, fit(faces)]))
export const symbolPaths = (kind: Kind) => symbols.get(kind)
