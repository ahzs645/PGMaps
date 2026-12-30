import { seededRandom } from '@/lib/seededRandom'
import { halfPi, Shapes, tau, type Point } from './shapes'
import { fenderProfile, fenderEdge } from './vehicle/fenders'
import { harmonyShape } from './vehicle/hood'

const black = 0x18191c,
  rubber = 0x252429,
  trim = 0x424147,
  silver = 0xb9b7ab
const both = [-1, 1]

// Original front tyre diameters in inches, oversized rears on both rigs.
export const wheelSize = (rear: boolean, ed: boolean) => (rear ? 0.292 : ((ed ? 15 : 13) * 0.0254) / 2)
export const wheelWidth = (rear: boolean, ed: boolean) => (rear ? 0.252 : ed ? 0.164 : 0.146)

// Small staggered turf blocks on the front wheels, deep, broad lugs at
// the back. Each block's lower rim is embedded in the tyre carcass.
function tread(g: Shapes, r: number, width: number, steps: number, rear: boolean) {
  const rows = rear ? 4 : 5
  const corners = [
    [-1, -1],
    [-1, 1],
    [1, 1],
    [1, -1],
  ]
  for (let lane = 0; lane < rows; lane++) {
    const x = (lane + 0.5) / rows - 0.5
    for (let i = 0; i < steps; i++) {
      const a = (tau * (i + (lane % 2) * 0.46)) / steps
      const base = g.p.length / 3
      for (const top of [false, true]) {
        for (const [u, v] of corners) {
          const dx = x + (u * (top ? 0.385 : 0.445)) / rows
          const h = r * (top ? 1 - 0.04 * (2 * dx) ** 6 : 0.911 - 0.11 * (2 * dx) ** 6)
          const b = a + ((v * (top ? 0.36 : 0.435) + u * Math.sign(x) * (rear ? 0.15 : 0.057)) * tau) / steps
          g.point(dx * width, Math.cos(b) * h, Math.sin(b) * h, top ? (i % 3 === 1 ? 0x3c3836 : 0x353332) : 0x17161a)
        }
      }
      for (let k = 0; k < 4; k++) {
        const u = base + k,
          v = base + ((k + 1) % 4)
        g.quad(u, v, v + 4, u + 4)
      }
      g.quad(base + 4, base + 5, base + 6, base + 7)
    }
  }
}

/** Spin the entire cross-section, from the recessed hub through the rolled
 * rim, sidewall and tread, into a single closed wheel. Its axle is X. */
export function tyre(rear: boolean, ed: boolean) {
  const g = new Shapes()
  const r = wheelSize(rear, ed)
  const width = wheelWidth(rear, ed)
  const steel = ed ? 0xe8ae28 : rear ? 0x262427 : 0x37332f
  const lip = ed ? 0xf6cd4b : rear ? 0x6a6763 : 0x7d756a
  const steps = rear ? 26 : 24
  const section = [
    [0.606, rear ? 0.006 : 0.082, rear ? 0x837967 : black],
    [0.606, 0.114, rear ? silver : steel],
    [0.475, 0.116, steel],
    [0.441, 0.31, steel],
    [0.321, 0.36, steel],
    [0.43, 0.512, steel],
    [0.485, 0.531, lip],
    [0.487, 0.568, lip],
    [0.446, 0.596, 0x18191c],
    [0.49, 0.715, 0x242429],
    [0.497, 0.826, 0x302d2c],
    [0.444, 0.917, 0x373333],
    [0.304, 0.951, rubber],
  ] as const
  let prev = -1
  for (const side of both) {
    for (const [offset, h, tint] of side === -1 ? section : [...section].reverse()) {
      const start = g.p.length / 3
      for (let i = 0; i < steps; i++) {
        const a = (tau * i) / steps
        g.point(side * offset * width, h * r * Math.cos(a), h * r * Math.sin(a), tint)
      }
      if (prev >= 0)
        for (let i = 0; i < steps; i++) {
          const next = (i + 1) % steps
          g.quad(prev + i, prev + next, start + next, start + i)
        }
      prev = start
    }
    if (rear)
      for (let i = 0; i < 5; i++) {
        const a = (tau * i) / 5
        g.block(
          silver,
          [side * width * 0.461, r * 0.239 * Math.cos(a), r * 0.239 * Math.sin(a)],
          [0.019, 0.021, 0.018],
          [a, 0, 0],
        )
        g.block(
          black,
          [side * width * 0.387, r * 0.408 * Math.cos(a + 0.62), r * 0.408 * Math.sin(a + 0.62)],
          [0.013, 0.026, 0.032],
          [a + 0.62, 0, 0],
        )
      }
  }
  // The detached front tyre has an open hub. Close the recess around
  // the spindle, visible from above as Michael picks it up.
  if (!rear) {
    for (let i = 0; i < steps; i++) {
      const next = (i + 1) % steps
      g.quad(prev + i, prev + next, next, i)
    }
  }
  tread(g, r, width, steps, rear)
  return g
}

// The upright black object in Michael's solo shots is the action camera
// fastened to the hood. The mount alone is visible early in the trip.
export function hoodCamera() {
  const g = new Shapes()
  g.block(black, [0, 0.963, -0.804], [0.018, 0.052, 0.018])
  g.block(trim, [0, 0.976, -0.804], [0.038, 0.023, 0.025])
  g.soft(black, [0, 1.052, -0.804], [0.046, 0.139, 0.036], 0.013)
  g.disc(0x4b4b51, [0, 1.096, -0.782], 0.016, 0.014, [halfPi, 0, 0])
  g.block(0x416788, [0, 1.096, -0.774], [0.016, 0.016, 0.003])
  g.block(0xf34b22, [0.009, 1.031, -0.784], [0.005, 0.005, 0.004])
  return g
}

export function motor(ed: boolean) {
  const g = new Shapes()
  g.soft(ed ? 0x444144 : 0x625952, [0, 0.591, -0.57], [0.421, 0.327, 0.375], 0.041)
  g.block(black, [0, 0.604, -0.797], [0.371, 0.289, 0.152])
  // Raised shroud, vented fan and the thin aluminium rim on the 160.
  g.disc(0x222226, [0, 0.751, -0.581], 0.185, 0.12)
  g.disc(ed ? 0x999691 : trim, [0, 0.814, -0.581], 0.16, 0.018)
  g.disc(0x101012, [0, 0.824, -0.581], 0.139, 0.011)
  g.disc(0x39363a, [0, 0.831, -0.581], 0.05, 0.019)
  g.disc(0x858078, [0, 0.842, -0.581], 0.018, 0.01)
  for (let i = 0; i < 26; i++) {
    const a = (tau * i) / 26
    g.block(
      0x343335,
      [Math.cos(a) * 0.091, 0.832, -0.581 + Math.sin(a) * 0.091],
      [0.09, 0.009, 0.008],
      [0, -a + 0.23, 0],
    )
  }
  for (const sign of both) {
    for (let i = 0; i < 6; i++) g.block(0x938d7c, [sign * 0.212, 0.528 + i * 0.027, -0.519], [0.044, 0.018, 0.212])
    const colour = sign > 0 ? 0xe2372a : 0x393638
    const terminal = ed ? -0.348 : -0.802
    const h = ed ? 0.806 : 0.762
    g.disc(silver, [sign * 0.15, h, terminal], 0.02, 0.035)
    g.rod(colour, [sign * 0.15, h + 0.011, terminal], [sign * 0.237, h + 0.016, -0.571], 0.011)
    g.rod(colour, [sign * 0.237, h + 0.016, -0.571], [sign * 0.243, 0.559, -0.482], 0.011)
    g.rod(colour, [sign * 0.243, 0.559, -0.482], [sign * 0.168, 0.521, -0.346], 0.011)
  }
  if (ed) {
    // Battery just ahead of the dashboard with a coiled red lead.
    g.block(black, [0, 0.619, -0.31], [0.393, 0.351, 0.151])
    g.block(0x353438, [0, 0.788, -0.31], [0.401, 0.025, 0.153])
    g.block(0xb9b5a7, [0.01, 0.63, -0.309], [0.407, 0.103, 0.094])
    g.ring(0xe13826, [0.056, 0.826, -0.306], 0.059, 0.008, [halfPi, 0, 0.24], [1.53, 0.78, 1])
    g.rod(0xe13826, [-0.121, 0.817, -0.287], [0.152, 0.831, -0.351], 0.008)
    g.rod(0xe13826, [0.15, 0.83, -0.349], [0.191, 0.846, -0.271], 0.009)
    g.disc(0xf3be31, [0.193, 0.751, -0.451], 0.031, 0.025)
    g.block(0x999489, [0, 0.753, -0.805], [0.179, 0.009, 0.052])
  } else {
    g.soft(0xa52829, [0, 0.626, -0.314], [0.383, 0.353, 0.152], 0.041)
    g.disc(0x332f35, [0.089, 0.815, -0.316], 0.055, 0.049)
    g.disc(0x565354, [0.089, 0.842, -0.316], 0.044, 0.012)
    for (let i = 0; i < 3; i++)
      g.block([0x449bd6, 0xf39522, 0xd4453c][i], [-0.13 + 0.032 * i, 0.811, -0.32], [0.026, 0.041, 0.023])
  }
  return g
}

export function splash(ed: boolean) {
  const rng = seededRandom(ed ? 913 : 347)
  const g = new Shapes()
  const onHood = (x: number, y: number, z: number): Point => (ed ? [x, y, z] : harmonyShape(x, y, z))
  for (let i = 0; i < 83; i++) {
    const tint = [0x553925, 0x7c5a3d, 0x634634, 0x8e694c][i % 4]
    const size = 0.008 + 0.036 * rng() ** 2
    const side = i % 2 === 1 ? 1 : -1
    if (i < 18)
      g.stone(
        tint,
        onHood((rng() - 0.5) * 0.369, ed ? 0.976 : 0.932, -0.755 + 0.49 * rng()),
        [size, 0.014, size],
        [0, i, 0.05],
      )
    else if (i < 48)
      g.stone(
        tint,
        onHood(side * (ed ? 0.262 : 0.272), 0.442 + rng() * 0.233, -0.786 + 0.52 * rng()),
        [0.015, size, size * 1.43],
        [i, 0, 0],
      )
    else {
      const edge = fenderProfile(ed)
      const j = 5 + Math.floor((edge.length - 6) * rng())
      const [y, z] = edge[j]
      const a = Math.atan2(y - edge[j + 1][0], edge[j + 1][1] - z)
      g.stone(tint, [side * fenderEdge(ed), y - 0.023, z], [0.022, size, size * 1.66], [a, 0, 0])
    }
  }
  return g
}

export function winch(g: Shapes) {
  // Electric motor and cable spool across the front bumper.
  g.block(black, [0, 0.287, -0.924], [0.565, 0.082, 0.237])
  g.rod(0x39383b, [-0.241, 0.375, -0.973], [0.213, 0.375, -0.973], 0.069)
  g.rod(black, [-0.214, 0.372, -0.973], [-0.069, 0.372, -0.973], 0.08)
  g.block(0xf7dcbc, [-0.146, 0.383, -1.052], [0.111, 0.045, 0.009])
  g.block(0xdb5328, [-0.146, 0.395, -1.058], [0.112, 0.012, 0.008])
  for (let i = 0; i < 7; i++) {
    const x = -0.033 + i * 0.02
    g.rod(i % 2 ? silver : 0x88817a, [x - 0.01, 0.375, -0.973], [x + 0.01, 0.375, -0.973], 0.061)
  }
  for (const x of [-0.068, 0.121]) {
    g.block(black, [x, 0.362, -0.988], [0.023, 0.169, 0.181])
    g.rod(silver, [x, 0.302, -1.082], [x, 0.391, -1.082], 0.011)
    g.block(silver, [x, 0.406, -1.084], [0.011, 0.01, 0.008])
  }
  for (const y of [0.32, 0.397]) g.rod(trim, [-0.076, y, -1.084], [0.132, y, -1.084], 0.014)
  g.ring(0x937658, [0.027, 0.301, -1.114], 0.042, 0.009, [0.14, 0.38, 0])
  g.rod(silver, [0.018, 0.349, -1.04], [0.023, 0.34, -1.101], 0.009)
}
