import { seededRandom } from '@/lib/seededRandom'
import { letters } from '../buildings'
import { halfPi, Shapes, type Point } from '../shapes'

export const red = 0xc41f35,
  green = 0x327b46
export const hinge: Point = [0, 0.438, -0.892]

/** The Harmony's bonnet falls and narrows towards its nose, with a slightly
 * crowned top. Everything fixed to the sheet goes through the same shape. */
export function harmonyShape(x: number, y: number, z: number): Point {
  const ahead = Math.min(1, Math.max(0, (-0.3 - z) / 0.62))
  const up = Math.min(1, Math.max(0, (y - 0.47) / 0.44))
  const fall = 0.078 * ahead ** 1.5 + 0.02 * (x / 0.271) ** 2
  return [x * (1 - 0.11 * ahead - 0.045 * up * up), y - fall * up, z + 0.034 * ahead * up * up]
}

const black = 0x18191c,
  trim = 0x424147,
  silver = 0xb9b7ab
const axle: Point = [0, 0, halfPi]
const both = [-1, 1]

// The lettering on the buildings faces +Z. Turn the same flat pen strokes
// onto each side panel, keeping the model numbers readable on both sides.
function decal(g: Shapes, side: number, text: string, x: number, y: number, z: number, height: number, tint: number) {
  const start = g.p.length
  letters(g, text, 0, y, 0, height, tint)
  for (let i = start; i < g.p.length; i += 3) {
    g.p[i + 2] = z - side * g.p[i]
    g.p[i] = side * x
  }
}

// Viewed from the side, the Harmony's four vents run around the bend
// between the grille and hood. Each row gives height, Z, the angle of the
// sheet, the half-width of the vent and its depth as a fraction of 20 mm.
const nose = [
  [0.438, -0.936, 0, 0.014, 0],
  [0.458, -0.953, 0, 0.014, 0],
  [0.514, -0.957, 0, 0.014, 0],
  [0.54, -0.953, 0, 0.011, 0],
  [0.547, -0.953, 0, 0.015, 0.55],
  [0.559, -0.954, 0, 0.024, 1],
  [0.585, -0.956, 0, 0.03, 1],
  [0.642, -0.957, 0, 0.032, 1],
  [0.812, -0.956, 0, 0.032, 1],
  [0.844, -0.952, 0.27, 0.031, 1],
  [0.876, -0.938, 0.56, 0.03, 1],
  [0.898, -0.92, 0.8, 0.028, 1],
  [0.91, -0.905, 0.96, 0.023, 1],
  [0.916, -0.896, 1.05, 0.012, 0.57],
  [0.92, -0.887, 1.13, 0.01, 0],
  [0.93, -0.858, 1.39, 0.013, 0],
  [0.932, -0.836, halfPi, 0.013, 0],
  [0.932, -0.7, halfPi, 0.013, 0],
  [0.932, -0.55, halfPi, 0.013, 0],
  [0.932, -0.4, halfPi, 0.013, 0],
  [0.932, -0.263, halfPi, 0.013, 0],
  [0.922, -0.227, halfPi, 0.013, 0],
]

// Close one end of the U-shaped pressing with a flat return. Repeating the
// edge vertices keeps the small cut faces from changing the hood's normals.
function foldedEdge(g: Shapes, outer: number, inner: number, front: boolean) {
  const start = g.p.length / 3
  const end = start + inner - outer
  const colour = 0x931824
  for (let i = outer * 3; i < (inner + 4) * 3; i += 3) g.point(g.p[i], g.p[i + 1], g.p[i + 2], colour)
  const triangle = (a: number, b: number, c: number) => {
    if (front) g.face(c, b, a)
    else g.face(a, b, c)
  }
  for (const s of both) {
    const corner = s > 0 ? end - 1 : start
    const lip = s > 0 ? end + 1 : end + 2
    for (let i = 0; i < 4; i++) {
      const k = corner - i * s
      if (s > 0) triangle(k, k - 1, lip)
      else triangle(k + 1, k, lip)
    }
    if (s > 0) triangle(corner, lip, end)
    else triangle(corner, end + 3, lip)
  }
  for (let i = start + 4; i < end - 5; i++) triangle(i + 1, i, end + 2)
  triangle(end - 5, end + 2, end + 1)
}

function harmony(g: Shapes) {
  const shadow = 0x931824,
    lip = 0xe74445
  // Sweep one continuous cross section. The slot edges turn inwards at
  // the chin and recess into the metal, including on the curved part.
  let previous = -1
  const perimeter: [number, number][] = []
  for (const [row, [y, z, slope, w, recess]] of nose.entries()) {
    const sy = Math.sin(slope),
      cz = Math.cos(slope)
    const base = g.p.length / 3
    const at = (x: number, depth: number, c: number) => g.point(x, y - depth * sy, z + depth * cz, c)
    const corner = (side: number, a: number) => {
      at(side * (0.196 + 0.075 * Math.sin(a)), 0.075 * (1 - Math.cos(a)), a > 0.5 && a < 1.3 ? lip : red)
    }
    for (let i = 4; i > 0; i--) corner(-1, (i * halfPi) / 4)
    at(-0.196, 0, red)
    for (const j of [-1.5, -0.5, 0.5, 1.5]) {
      const x = j * (y < 0.582 ? 0.092 : 0.098)
      const rim = recess ? lip : red
      const side = recess ? shadow : red
      const inside = recess ? 0x140f14 : red
      at(x - w - 0.008, 0, rim)
      at(x - w - 0.003, 0.006 * recess, side)
      at(x - w, 0.02 * recess, inside)
      at(x + w, 0.02 * recess, inside)
      at(x + w + 0.003, 0.006 * recess, side)
      at(x + w + 0.008, 0, rim)
      at((j + 0.5) * 0.098, 0, red)
    }
    for (let i = 1; i <= 4; i++) corner(1, (i * halfPi) / 4)
    const inner = g.p.length / 3
    at(0.258, 0.075, shadow)
    at(0.196, 0.025, shadow)
    at(-0.196, 0.025, shadow)
    at(-0.258, 0.075, shadow)
    perimeter.push([y - 0.075 * sy, z + 0.075 * cz])
    const n = inner + 4 - base
    if (row === 0 || row === nose.length - 1) foldedEdge(g, base, inner, row === 0)
    if (previous >= 0)
      for (let k = 0; k < n; k++) {
        const next = (k + 1) % n
        g.quad(previous + k, base + k, base + next, previous + next)
      }
    previous = base
  }

  perimeter.push([0.438, -0.227])
  for (const s of both) {
    for (const outer of [true, false]) {
      const x = s * (outer ? 0.271 : 0.258)
      const hub = g.point(x, 0.638, -0.554, outer ? red : shadow)
      for (const [y, z] of perimeter) g.point(x, y, z, outer ? (y > 0.505 ? red : 0xbf242f) : shadow)
      for (let i = 0; i < perimeter.length; i++) {
        const a = hub + 1 + i
        const b = hub + 1 + ((i + 1) % perimeter.length)
        if (s === (outer ? 1 : -1)) g.face(hub, a, b)
        else g.face(hub, b, a)
      }
    }
    g.block(shadow, [s * 0.264, 0.644, -0.229], [0.014, 0.413, 0.005])
    g.block(shadow, [s * 0.264, 0.438, -0.556], [0.014, 0.005, 0.658])
    // A faded red and cream rub strip, worn paint and the bonnet catches.
    g.block(0xb2262d, [s * 0.272, 0.706, -0.581], [0.005, 0.037, 0.505])
    for (const offset of [-0.015, 0.015]) g.block(0xe07962, [s * 0.275, 0.706 + offset, -0.581], [0.003, 0.004, 0.505])
    decal(g, s, 'H2013', 0.277, 0.706, -0.404, 0.023, 0xf0ad85)
    g.disc(black, [s * 0.272, 0.836, -0.316], 0.012, 0.011, axle)
    g.block(trim, [s * 0.273, 0.478, -0.287], [0.016, 0.095, 0.018], [0.282, 0, 0])
    g.block(silver, [s * 0.277, 0.508, -0.281], [0.021, 0.013, 0.013])
  }
  g.soft(0xb52027, [0, 0.442, -0.868], [0.509, 0.043, 0.194], 0.02)
  g.block(0xa39c89, [0.145, 0.47, -0.957], [0.094, 0.024, 0.012])
  g.disc(0x232229, [0, 0.934, -0.802], 0.034, 0.014)
  g.disc(0x53433d, [0, 0.941, -0.802], 0.019, 0.009)
  const rng = seededRandom(481)
  for (let i = 0; i < 47; i++) {
    const side = i % 2 === 1 ? 1 : -1
    const x = side * (0.098 + 0.086 * rng()),
      z = -0.753 + 0.444 * rng(),
      y = 0.471 + 0.343 * rng()
    const tint = i % 4 === 0 ? 0xc6544b : 0xe85953
    const len = 0.007 + 0.063 * rng() ** 3
    const p = g.p.length / 3
    if (i % 3 === 0) {
      g.point(x, 0.935, z, tint)
      g.point(x - 0.008, 0.935, z + len, tint)
      g.point(x + 0.003, 0.935, z, tint)
    } else {
      g.point(side * 0.2745, y, z, tint)
      g.point(side * 0.2745, y + 0.004 * side, z, tint)
      g.point(side * 0.2745, y + 0.013, z + len, tint)
    }
    g.face(p, p + 1, p + 2)
  }
  for (let i = 0; i < g.p.length; i += 3)
    [g.p[i], g.p[i + 1], g.p[i + 2]] = harmonyShape(g.p[i], g.p[i + 1], g.p[i + 2])
}

// The forked pinstripes start yellow at the nose and fade to mint green.
// Each narrow ribbon lies directly on the panel, with no image maps.
function flame(g: Shapes, point: (along: number, across: number) => Point, flip: boolean) {
  const path = [
    [0.01, -0.001],
    [0.026, -0.03],
    [0.071, -0.045],
    [0.051, -0.023],
    [0.063, -0.018],
    [0.134, -0.039],
    [0.185, -0.031],
    [0.225, -0.045],
    [0.194, -0.018],
    [0.164, -0.017],
    [0.14, -0.008],
    [0.18, 0.003],
    [0.248, -0.006],
    [0.3, 0.015],
    [0.245, 0.008],
    [0.208, 0.019],
    [0.159, 0.014],
    [0.15, 0.025],
    [0.183, 0.043],
    [0.115, 0.035],
    [0.071, 0.01],
    [0.061, 0.024],
    [0.078, 0.042],
    [0.03, 0.028],
  ]
  const base = g.p.length / 3
  for (let i = 0; i < path.length; i++) {
    const [z, x] = path[i]
    const a = path[(i + path.length - 1) % path.length]
    const b = path[(i + 1) % path.length]
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0])
    const width = z < 0.14 ? 0.005 : 0.0036
    for (const side of both)
      g.point(
        ...point(z - side * width * Math.sin(angle), x + side * width * Math.cos(angle)),
        z > 0.163 ? 0x95dc98 : 0xffda52,
      )
    const u = base + 2 * i
    const v = base + 2 * ((i + 1) % path.length)
    if (flip) g.quad(u, u + 1, v + 1, v)
    else g.quad(u, v, v + 1, u + 1)
  }
}

function deere(g: Shapes) {
  const shadow = 0x1a4229
  // A double skin keeps the inside painted when the hood lifts off the fan.
  let last = -1
  for (const [z, h, w] of [
    [-0.96, 0.935, 0.244],
    [-0.923, 0.969, 0.26],
    [-0.87, 0.976, 0.262],
    [-0.252, 0.976, 0.262],
    [-0.217, 0.966, 0.262],
  ]) {
    const base = g.p.length / 3
    const curve = [
      [-w, 0.438, shadow],
      [-w, h - 0.034, green],
      [-w + 0.009, h - 0.01, 0x4e9e60],
      [-w + 0.034, h, green],
      [w - 0.034, h, green],
      [w - 0.009, h - 0.01, 0x4e9e60],
      [w, h - 0.034, green],
      [w, 0.438, shadow],
    ]
    for (const [x, y, tint] of curve) g.point(x, y, z, tint)
    for (const [x, y] of [...curve].reverse()) g.point(x * 0.955, y - 0.014, z, shadow)
    const n = curve.length * 2
    if (last >= 0)
      for (let k = 0; k < n; k++) {
        const next = (k + 1) % n
        g.quad(last + k, base + k, base + next, last + next)
      }
    last = base
  }
  for (let i = 0; i < 7; i++) {
    g.quad(last + i, last + 15 - i, last + 14 - i, last + i + 1)
  }
  // Open grille under a wide black header. Daylight shows through the
  // vertical slats in the service view.
  g.block(black, [0, 0.877, -0.954], [0.448, 0.11, 0.041])
  g.block(trim, [0, 0.817, -0.955], [0.452, 0.016, 0.052])
  g.block(0x24272a, [0, 0.448, -0.955], [0.468, 0.034, 0.055])
  for (let i = -7; i <= 7; i++) {
    g.block(0x393939, [i * 0.029, 0.637, -0.937], [0.013, 0.352, 0.074])
    g.block(0x686668, [i * 0.029, 0.637, -0.975], [0.009, 0.352, 0.006])
  }
  for (const sign of both) {
    g.block(green, [sign * 0.232, 0.687, -0.952], [0.026, 0.492, 0.044])
    g.block(0x212529, [sign * 0.264, 0.816, -0.59], [0.006, 0.067, 0.659])
    g.block(0xffce45, [sign * 0.267, 0.816, -0.59], [0.005, 0.055, 0.659])
    g.block(0x202927, [sign * 0.27, 0.816, -0.847], [0.004, 0.059, 0.14])
    decal(g, sign, '160', 0.274, 0.816, -0.847, 0.038, 0xffda52)
    decal(g, sign, 'JOHN DEERE', 0.271, 0.816, -0.46, 0.036, black)
    flame(g, (z, x) => [sign * 0.123 + x * 1.2, 0.978, -0.861 + z * 1.46], false)
    flame(g, (z, x) => [sign * 0.264, 0.597 + x, -0.865 + z], sign > 0)
  }
  g.disc(0x202727, [0, 0.978, -0.82], 0.042, 0.008)
}

export function bonnet(ed: boolean) {
  const g = new Shapes()
  if (ed) deere(g)
  else harmony(g)
  return g
}
