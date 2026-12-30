import { Shapes, type Point } from '../shapes'
import { red, green } from './hood'

const black = 0x18191c
const both = [-1, 1]

// Height and longitudinal station of the pressing. The footboard flows
// into a round wheel arch on the Honda and a flatter squared one on the 160.
const steps = [
  [0.336, -0.372],
  [0.336, 0.062],
  [0.342, 0.098],
  [0.361, 0.128],
  [0.4, 0.147],
]
const harmony = [
  ...steps,
  [0.48, 0.171],
  [0.545, 0.206],
  [0.602, 0.255],
  [0.647, 0.307],
  [0.679, 0.375],
  [0.698, 0.452],
  [0.701, 0.529],
  [0.69, 0.614],
  [0.662, 0.692],
  [0.614, 0.767],
  [0.55, 0.831],
]
const deere = [
  ...steps,
  [0.539, 0.177],
  [0.635, 0.261],
  [0.667, 0.316],
  [0.673, 0.359],
  [0.673, 0.665],
  [0.655, 0.71],
  [0.581, 0.799],
  [0.544, 0.82],
]
export const fenderProfile = (ed: boolean) => (ed ? deere : harmony)
export const fenderEdge = (ed: boolean) => (ed ? 0.495 : 0.465)

export const selectorPivot = (ed: boolean): Point => [0.336, ed ? 0.676 : 0.704, 0.517]

export function fenders(g: Shapes, ed: boolean) {
  const edge = fenderEdge(ed)
  const metal = ed ? green : red
  const shadow = ed ? 0x19462a : 0x94171f
  const lip = ed ? 0x4c995e : 0xe34244
  const profile = fenderProfile(ed)
  const section = [
    [0.193, 0, metal],
    [edge - 0.038, 0, metal],
    [edge - 0.018, 0.003, lip],
    [edge - 0.005, 0.012, lip],
    [edge, 0.029, metal],
    [edge, 0.051, metal],
    [edge - 0.009, 0.058, shadow],
    [edge - 0.019, 0.051, shadow],
    [edge - 0.023, 0.018, shadow],
    [0.193, 0.018, shadow],
  ]
  for (const s of both) {
    const first = g.p.length / 3
    const n = section.length
    for (const [row, [y, z]] of profile.entries()) {
      const a = profile[Math.max(0, row - 1)]
      const b = profile[Math.min(profile.length - 1, row + 1)]
      const slope = Math.atan2(b[0] - a[0], b[1] - a[1])
      const base = g.p.length / 3
      for (const [k, [x, depth, tint]] of section.entries()) {
        const i = g.point(s * x, y - Math.cos(slope) * depth, z + Math.sin(slope) * depth, tint)
        const j = base + ((k + 1) % n)
        if (row && s > 0) g.quad(i - n, i, j, j - n)
        if (row && s < 0) g.quad(j - n, j, i, i - n)
      }
    }
    const last = g.p.length / 3 - n
    for (let i = 0; i < n / 2 - 1; i++) {
      const front = first + i,
        back = last + i
      const u = first + n - 1 - i,
        v = last + n - 1 - i
      if (s > 0) {
        g.quad(front, front + 1, u - 1, u)
        g.quad(back, v, v - 1, back + 1)
      } else {
        g.quad(front, u, u - 1, front + 1)
        g.quad(back, back + 1, v - 1, v)
      }
    }
    g.block(black, [s * 0.336, 0.342, -0.123], [0.213, 0.014, 0.441])
    for (let i = -3; i < 4; i++) g.block(0x414045, [s * 0.337, 0.354, i * 0.061 - 0.123], [0.198, 0.011, 0.015])
    g.rod(black, [s * 0.342, 0.332, -0.282], [s * 0.342, 0.396, -0.328], 0.013)
    g.block(black, [s * 0.342, 0.397, -0.328], [0.11, 0.02, 0.093], [0.36, 0, 0])
    g.block(black, [s * 0.35, 0.515, 0.804], [0.189, 0.077, 0.038], [0.482, 0, 0])
    g.block(0xe74324, [s * 0.35, 0.527, 0.825], [0.145, 0.031, 0.011], [0.482, 0, 0])
  }

  const [x, y, z] = selectorPivot(ed)
  // The selector travels in a black recessed gate beside the seat.
  g.soft(black, [x + 0.013, y, z], [0.115, 0.019, 0.225], 0.009)
  g.block(0x09090c, [x, y + 0.011, z], [0.023, 0.005, 0.188])
  for (let i = -3; i <= 3; i++)
    g.block(i === 0 ? 0xffb938 : 0xbab7aa, [0.384, y + 0.012, z + i * 0.026], [0.019, 0.005, 0.005])
  if (!ed) {
    // Key barrel in the forward slope of the right mudguard.
    g.disc(black, [0.393, 0.669, 0.341], 0.038, 0.017, [-0.442, 0, 0])
    g.disc(0xbfb6a4, [0.393, 0.681, 0.336], 0.022, 0.013, [-0.442, 0, 0])
    g.block(black, [0.393, 0.7, 0.329], [0.013, 0.046, 0.037], [-0.442, 0, 0])
  }
}
