/**
 * Roadside sets. The fronts face local +Z, with ground near y = 0. The
 * locations on the map have different degrees of certainty. These are
 * stylized sets based on the film, scaled to the ride's compressed streets.
 */
import * as T from 'three'
import type { Stop } from '../core/trip'
import { halfPi, Shapes } from './shapes'

const ivory = 0xfff2d7,
  wood = 0x69432d,
  dark = 0x302b2b,
  steel = 0x746960,
  red = 0xb33122,
  teal = 0x195849
const glass = 0x263e48,
  sky = 0x5d7886,
  concrete = 0xaf9f87,
  rust = 0x8e4833,
  gold = 0xffc24a
const sheet = new T.PlaneGeometry()
const front: [number, number, number] = [halfPi, 0, 0]

// Painted details need only a front face. One quad per stroke keeps all
// lettering crisp in the shared colour mesh without textures or fonts.
export function paint(g: Shapes, c: number, x: number, y: number, z: number, w: number, h: number, angle = 0) {
  g.solid(sheet, c, [x, y, z], [w, h, 1], [0, 0, angle])
}

// Single-stroke road lettering stays sharp at any scale in either renderer.
// Each pair is a point in a 4 by 6 grid. Spaces lift the pen.
const alphabet: Record<string, string> = {
  A: '002640 1343',
  B: '00063645443303 33414000',
  C: '4516260501113041',
  D: '00062645413000',
  E: '46060040 0333',
  F: '000646 0333',
  G: '45162605011130414323',
  H: '0006 0343 4046',
  I: '0646 2620 0040',
  J: '0646 36311001',
  K: '0006 0346 1340',
  L: '060040',
  M: '0006234640',
  N: '00064046',
  O: '103041453616050110',
  P: '00063645443303',
  Q: '103041453616050110 2240',
  R: '00063645443303 2340',
  S: '453616050413334241301001',
  T: '0646 2620',
  U: '060110304146',
  V: '062046',
  W: '0610233046',
  X: '0640 0046',
  Y: '062346 2320',
  Z: '06460040',
  0: '103041453616050110 0145',
  1: '152620 1040',
  2: '0516364544030040',
  3: '063645443343413000 1333',
  4: '3630 360242',
  5: '460603334241301001',
  6: '36160501103041423303',
  7: '064610',
  8: '1030414233130405163645443313020110',
  9: '10424536160504133343',
  '-': '0343',
  '↑': '2026 032643',
  "'": '1626 2614',
}
export function letters(g: Shapes, text: string, x: number, y: number, z: number, height: number, tint: number) {
  const unit = height / 6
  let left = x - (text.length * 6.25 - 2.25) * unit * 0.5
  for (const c of text) {
    const strokes = alphabet[c]
    if (strokes)
      for (const stroke of strokes.split(' ')) {
        for (let j = 2; j < stroke.length; j += 2) {
          const x0 = Number(stroke[j - 2]),
            y0 = Number(stroke[j - 1])
          const dx = Number(stroke[j]) - x0,
            dy = Number(stroke[j + 1]) - y0
          paint(
            g,
            tint,
            left + (x0 + 0.5 * dx) * unit,
            y + (y0 + 0.5 * dy - 3) * unit,
            z,
            (Math.hypot(dx, dy) + 0.78) * unit,
            unit,
            Math.atan2(dy, dx),
          )
        }
      }
    left += 6.25 * unit
  }
}

export function board(g: Shapes, title: string, sub: string, x: number, y: number, z: number, w: number, c = teal) {
  for (const side of [-1, 1])
    g.block(0x737268, [x + side * w * 0.348, y / 2 - 0.26, z - 0.067], [0.095, y + 0.64, 0.088])
  const h = w * 0.396
  g.block(ivory, [x, y, z], [w, h, 0.105])
  paint(g, c, x, y, z + 0.095, w - 0.077, h - 0.077)
  const big = Math.min(w * 0.118, w / (title.length + 1))
  letters(g, title, x, y + h * 0.158, z + 0.14, big, ivory)
  letters(g, sub, x, y - h * 0.17, z + 0.14, Math.min(big * 0.756, w / (sub.length + 1)), ivory)
}

export function plaque(
  g: Shapes,
  text: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  c: number,
  ink = ivory,
) {
  g.block(c, [x, y, z], [w, h, 0.16])
  letters(g, text, x, y, z + 0.13, Math.min(h * 0.64, w / (text.length + 1)), ink)
}

export function windowPane(
  g: Shapes,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  frame = ivory,
  lit = false,
) {
  g.block(frame, [x, y, z], [w + 0.12, h + 0.12, 0.116])
  paint(g, lit ? 0xc17038 : glass, x, y, z + 0.093, w, h)
  paint(g, lit ? 0xffd084 : sky, x, y + 0.29 * h, z + 0.114, w, h * 0.41)
  paint(g, frame, x, y + 0.09 * h, z + 0.135, w, 0.045)
  paint(g, frame, x, y, z + 0.135, 0.052, h)
  g.block(frame, [x, y - h * 0.5 - 0.024, z + 0.026], [w + 0.23, 0.088, 0.221])
}

// The slab extends below grade at the edge of each levelled apron.
function forecourt(g: Shapes, w: number, d: number) {
  g.block(0x7c7570, [0, -0.47, d / 2], [w, 1.13, d])
  g.block(concrete, [0, 0.05, 2.2], [w, 0.26, 2.2])
  for (let x = -w / 2 + 0.62; x < w / 2; x += 2.51) g.block(0xe2cfab, [x, 0.103, (d + 3.4) / 2], [0.07, 0.02, d - 3.4])
}

function flagpole(g: Shapes, x: number, z: number) {
  g.block(steel, [x, 3.22, z], [0.062, 7.83, 0.062])
  g.stone(gold, [x, 7.22, z], [0.096, 0.096, 0.096])
  g.block(ivory, [x + 1, 6.54, z], [2, 1.12, 0.04])
  for (let i = 0; i < 7; i++) g.block(red, [x + 1, 7.055 - i * 0.172, z], [2, 0.09, 0.064])
  g.block(0x2b4368, [x + 0.4, 6.8, z], [0.8, 0.607, 0.083])
  for (let i = 0; i < 6; i++)
    paint(g, ivory, x + 0.16 + (i % 3) * 0.24, 6.67 + Math.floor(i / 3) * 0.23, z + 0.047, 0.062, 0.062)
}

function roof(
  g: Shapes,
  x: number,
  z: number,
  y: number,
  width: number,
  depth: number,
  colour: number,
  gable = 0xa8754f,
) {
  const slope = 0.3
  for (const side of [-1, 1]) {
    const panel = width / (2 * Math.cos(slope))
    g.block(
      colour,
      [x + side * width * 0.25, y - width * 0.25 * Math.tan(slope), z],
      [panel, 0.159, depth],
      [0, 0, -side * slope],
    )
  }
  const peak = new T.ConeGeometry(1, 1, 4, 1, false, Math.PI * 0.25)
  const rise = width * 0.5 * Math.tan(slope)
  g.solid(peak, gable, [x, y - rise * 0.5 - 0.071, z], [width * 0.692, rise, depth * 0.661])
  peak.dispose()
}

// White cargo boxes and raised dump beds flank the workshop at 05:06.
export function trailer(g: Shapes) {
  g.block(0x9c9385, [1.1, -1.379, -1.5], [18, 2.978, 10.2])
  for (let i = 0; i < 2; i++) {
    const x = -5.2,
      z = i * 3.02 - 1.016
    g.soft(0xe4e1d2, [x, 1.47, z], [4.65, 2.05, 2.38], 0.068)
    g.block(steel, [x, 0.55, z], [4.79, 0.23, 2.46])
    for (const side of [-1, 1]) {
      g.rod(steel, [x + 2.21, 0.516, z + side], [x + 3.52, 0.476, z], 0.082)
      g.block(steel, [x + 2.326, 1.48, z + side * 0.95], [0.061, 1.95, 0.061])
    }
    for (const dx of [-0.81, 0.032]) {
      g.disc(dark, [x + dx, 0.46, z + 1.156], 0.37, 0.28, front)
      g.disc(0xb5ad97, [x + dx, 0.46, z + 1.31], 0.185, 0.031, front)
    }
    g.block(0xc9c4b6, [x - 1.19, 1.51, z + 1.217], [1.14, 1.63, 0.042])
    g.block(steel, [x - 0.79, 1.509, z + 1.253], [0.173, 0.068, 0.032])
    g.block(red, [x - 2.22, 0.728, z + 1.219], [0.103, 0.22, 0.026])
    for (const x0 of [-2.27, -0.54, 0.49, 1.47, 2.26]) g.block(steel, [x + x0, 1.5, z + 1.19], [0.021, 1.88, 0.03])
  }
  g.block(0x53565a, [2.48, 1.69, -5.5], [9.93, 5.44, 5])
  roof(g, 2.48, -5.5, 5.96, 10.7, 6.33, 0x363638, 0xc4c0b4)
  for (let i = 0; i < 35; i++) paint(g, 0x737477, -2.31 + i * 0.28, 2.233, -2.99, 0.042, 4.31)
  g.block(dark, [2.43, 1.75, -2.91], [5.47, 3.5, 0.28])
  for (const x of [0.32, 4.54]) {
    paint(g, ivory, x, 3.15, -2.75, 1.4, 0.088)
    g.block(0xa03924, [x, 0.652, -2.58], [1.25, 1.15, 0.53])
    for (let i = 0; i < 3; i++) paint(g, steel, x, 0.69 + i * 0.19, -2.301, 1.06, 0.033)
  }
  plaque(g, 'RV-BOAT STORAGE', 2.42, 4.944, -2.235, 5.355, 0.592, 0xf5e771, dark)
  plaque(g, 'CARSON TRAILER', 2.42, 4.04, -2.64, 6.37, 0.86, ivory, 0x882621)
  letters(g, '8441', 6.49, 4.068, -2.947, 0.329, ivory)
  windowPane(g, -1.45, 1.79, -2.95, 1.22, 1.37)
  windowPane(g, 6.49, 1.45, -2.95, 1.45, 2.484, dark)
  for (const x of [6.359, 6.621]) g.block(steel, [x, 1.318, -2.77], [0.044, 0.451, 0.097])
  for (const y of [0.808, 1.184, 1.992]) paint(g, ivory, 6.167, y, -2.781, 0.374, 0.209)
  for (const x of [6.3, 9]) {
    g.block(steel, [x, 0.72, 0.66], [2.21, 0.23, 4.39])
    g.block(x === 9 ? rust : 0x444746, [x, 1.95, 0.21], [2.24, 1, 4.345], [0.48, 0, 0])
    g.block(dark, [x, 0.505, 0.8], [2.35, 0.81, 0.87])
    for (const dx of [-0.912, 0, 0.912]) g.block(steel, [x + dx, 0.978, 2.337], [0.061, 0.731, 0.087], [0.48, 0, 0])
    for (const dx of [-0.96, 0.96]) g.rod(steel, [x + dx, 0.71, -0.18], [x + dx, 2.06, -1.29], 0.048)
  }
}

function workshop(g: Shapes) {
  // Liberty Off-Road at 30:18. Frame an actual open bay so the workbench,
  // tool drawers and wheels can be inspected from the side and driver views.
  const pine = 0xca8b52
  g.block(concrete, [0, -0.44, -0.55], [16, 1.27, 9.7])
  g.block(wood, [0, 2.39, -4.82], [15, 5.24, 0.26])
  for (const side of [-1, 1]) {
    const x = 5.27 * side
    g.block(0x905836, [x, 2.41, -1.3], [4.33, 5.17, 7])
    for (let i = -4; i <= 4; i++) g.block(pine, [x + i * 0.485, 2.55, 2.231], [0.094, 4.85, 0.137])
  }
  for (let i = -4; i <= 3; i++) {
    g.block(wood, [0, 4.74, i], [6.24, 0.216, 0.13])
    for (const x of [-1.75, 1.75]) g.block(0xfff5cf, [x, 4.599, i], [1.93, 0.089, 0.148])
  }
  g.block(0x634e41, [0, 5.06, -0.79], [15.6, 0.204, 8.51])
  plaque(g, 'LIBERTY OFF-ROAD', 0, 5.11, 3.5, 10.11, 0.936, dark)
  g.block(0x3f6254, [-5.29, 1.7, 2.84], [3.79, 3.24, 1.49])
  for (let i = 0; i < 13; i++) paint(g, 0x2d463d, -7 + i * 0.287, 1.72, 3.6, 0.094, 2.96)
  for (const x of [-6.23, -4.42]) g.block(0xbec3ab, [x, 1.69, 3.64], [0.06, 2.91, 0.09])
  g.block(0xb2b4b5, [5.22, 2.12, 2.42], [3.48, 4.03, 0.28])
  for (let i = 0; i < 9; i++) paint(g, steel, 5.22, 0.6 + i * 0.41, 2.57, 3.37, 0.043)
  g.block(0x363233, [0, 2.721, -4.599], [5.446, 2.298, 0.161])
  for (let i = 0; i < 3; i++) {
    const y = 1.801 + 0.657 * i
    g.block(steel, [0, y, -4.27], [5.672, 0.099, 0.707])
    for (let j = 0; j < 10; j++) {
      const tint = [0xb85c2d, 0x5e8e84, 0x989692, 0xd9bd73, 0x55504e][(i * 3 + j * j + i * j) % 5]
      g.block(tint, [-2.365 + j * 0.509, y + 0.266, -4.29], [0.38, 0.284 + (j % 3) * 0.077, 0.342])
    }
  }
  g.block(red, [2.21, 0.92, 1.79], [1.42, 1.453, 0.91])
  for (let i = 0; i < 5; i++) paint(g, dark, 2.21, 0.54 + i * 0.241, 2.267, 1.28, 0.086)
  g.block(steel, [-0.36, 1.14, 1.76], [2.86, 0.18, 1.456])
  for (const x of [-1.62, 0.91]) for (const z of [1.19, 2.32]) g.block(dark, [x, 0.68, z], [0.097, 0.964, 0.102])
  g.block(0x306389, [-1.16, 1.506, 1.917], [0.56, 0.56, 0.47])
  g.ring(dark, [-0.18, 1.289, 1.937], 0.27, 0.066, front)
  g.ring(0xb99a6d, [0.532, 1.633, 1.913], 0.325, 0.081)
  g.disc(0x3f3831, [0.532, 1.633, 1.913], 0.263, 0.088, front)
  g.disc(steel, [0.532, 1.633, 1.957], 0.085, 0.125, front)
  for (const x of [-2.56, -2.11]) g.disc(0x417686, [x, 1.04, 1.18], 0.19, 1.71)
  for (let i = 0; i < 4; i++) {
    g.disc(dark, [5.37, 0.361 + i * 0.357, 3.41], 0.639, 0.315)
    g.disc(0x464347, [5.37, 0.53 + i * 0.357, 3.41], 0.265, 0.031)
  }
  g.disc(dark, [4.14, 0.78, 3.72], 0.608, 0.398, front)
  g.disc(steel, [4.14, 0.78, 3.936], 0.308, 0.047, front)
}

// The masonry porch, steps, long awning and lettering on the post are
// visible as Michael walks back to the mower at 25:48.
function market(g: Shapes) {
  forecourt(g, 14.9, 5.8)
  g.block(0xb17a54, [0, 1.34, -1.52], [14.6, 4.93, 6])
  g.block(0x9a5b38, [0, 0.234, 2.6], [14.61, 0.571, 2.51])
  for (let i = 0; i < 3; i++) g.block(concrete, [0, 0.241 + 0.095 * i, 4.56 - i * 0.29], [3.89, 0.24 + 0.022 * i, 0.31])
  for (const side of [-1, 1]) {
    g.block(0x905232, [side * 4.57, 0.937, 3.65], [5.19, 1.031, 0.436])
    for (let i = 0; i < 7; i++)
      for (let j = 0; j < 10; j++) {
        const x = 2.24 + j * 0.516 + (i % 2 ? 0.107 : 0)
        paint(
          g,
          [0xa6673d, 0xba844f, 0x884e35, 0xe0ad79][(i * 3 + j * j + j + i * j) % 4],
          side * x,
          0.543 + i * 0.137,
          3.917,
          0.497,
          0.129,
        )
      }
    g.block(0xe6c29b, [side * 4.6, 1.456, 3.67], [5.34, 0.132, 0.496])
    for (const x of [2.188, 5.08, 7.044]) g.block(wood, [side * x, 2.316, 3.68], [0.204, 2.194, 0.233])
    windowPane(g, side * 3.1, 1.942, 1.56, 3.26, 2.12, wood)
    windowPane(g, side * 0.581, 1.74, 1.56, 1.022, 2.32, wood)
  }
  g.block(0x78402b, [0, 3.59, 2.82], [15.54, 0.223, 3.22], [0.164, 0, 0])
  g.block(rust, [0, 3.9, -1.41], [14.74, 0.24, 6.46])
  g.block(0xe4bb8d, [2, 4.43, -0.58], [5.7, 1.46, 0.561])
  letters(g, 'MARKET', 2, 4.483, -0.27, 0.636, 0x6c231b)
  g.block(0x1b383d, [2.22, 2.394, 3.896], [0.471, 1.94, 0.174])
  for (const [i, c] of [...'MARKET'].entries()) letters(g, c, 2.22, 3.157 - i * 0.299, 4.06, 0.209, ivory)
  plaque(g, 'ICE', -3.369, 1.896, 2.17, 1.49, 0.728, ivory, red)
  g.block(ivory, [-3.369, 1.011, 1.986], [1.49, 1.103, 0.489])
  flagpole(g, -7.62, 0.37)
}

// Both visits use the same forecourt. The blue fascia, stone columns,
// three pump islands and green cupola are visible in the cut at 22:54.
function beatty(g: Shapes) {
  const navy = 0x1a5482
  forecourt(g, 17.6, 10.92)
  g.block(0xf1d5ad, [0, 1.57, -1.85], [19.12, 5.281, 7])
  g.block(0xab583c, [0, 4.24, -1.69], [19.53, 0.232, 7.61])
  for (let i = -5; i <= 5; i++) windowPane(g, i * 1.691, 1.38, 1.69, 1.367, 2.402, wood, i > 2)
  for (let i = -4; i <= 4; i++) g.block(0xb78f6b, [i * 2.245, 1.646, 2.319], [0.343, 3.39, 0.35])
  g.block(0xc19872, [0, 3.38, 2.12], [19.68, 0.388, 1.562])
  // Diner sign on its own raised stone front beside the pumps.
  g.block(0xac8164, [4.119, 4.269, 1.92], [5.42, 5.691, 0.51])
  for (let i = 0; i < 16; i++) paint(g, i % 2 ? 0xd09e7b : 0x906d58, 4.119, 2.4 + i * 0.274, 2.19, 5.379, 0.077)
  g.block(red, [4.119, 6.218, 2.257], [4.919, 1.646, 0.12])
  plaque(g, "DENNY'S", 4.119, 6.218, 2.362, 4.78, 1.479, 0xfac62b, 0x9f1e12)
  for (const x of [-4.616, -2.744])
    for (const z of [-1.628, 0.25]) {
      g.block(0xeacc9e, [x, 5.426, z], [0.281, 2.804, 0.281])
    }
  g.block(0xf4d7af, [-3.68, 6.81, -0.689], [2.895, 0.38, 2.895])
  g.oval(0x3c8b82, [-3.68, 7.02, -0.689], [1.352, 1.537, 1.352])
  g.rod(gold, [-3.68, 8.35, -0.689], [-3.68, 9.08, -0.689], 0.084, 'twig')
  g.block(ivory, [-1.226, 3.956, 7.568], [13.39, 0.374, 4.7])
  g.block(navy, [-1.226, 4.258, 7.568], [13.6, 0.606, 4.89])
  g.block(red, [-1.226, 4.317, 10.048], [8.24, 0.958, 0.159])
  letters(g, 'EDDIE WORLD', -1.226, 4.32, 10.179, 0.638, gold)
  for (const x of [-5.91, -1.226, 3.458]) {
    g.block(concrete, [x, 0.186, 7.626], [2.23, 0.24, 2.86])
    g.block(0x917b70, [x, 2, 7], [0.641, 3.71, 0.641])
    for (let i = 0; i < 10; i++) paint(g, i % 2 ? 0xd4b995 : concrete, x, 1.59 + 0.19 * i, 7.33, 0.628, 0.135)
    g.block(ivory, [x, 1.24, 8.064], [0.974, 1.947, 0.583])
    g.block(navy, [x, 0.764, 8.064], [1, 0.863, 0.6])
    paint(g, dark, x, 1.626, 8.372, 0.826, 0.634)
    paint(g, 0xadcee1, x, 1.777, 8.389, 0.46, 0.172)
    for (const side of [-1, 1]) {
      g.block(gold, [x + side * 0.846, 0.721, 8.586], [0.092, 1.22, 0.092])
      g.rod(dark, [x + side * 0.45, 1.984, 8.062], [x + side * 0.761, 0.573, 8.062], 0.04)
      g.rod(dark, [x + side * 0.761, 0.573, 8.062], [x + side * 0.467, 1.06, 8.25], 0.04)
    }
  }
}

function clownOffice(g: Shapes) {
  forecourt(g, 15, 5.9)
  const burgundy = 0x902b33
  g.block(burgundy, [0, 1.23, -1.91], [14.4, 4.726, 7.4])
  for (let i = -25; i <= 25; i++) paint(g, 0xb64c4b, i * 0.282, 1.875, 1.814, 0.06, 3.43)
  g.block(0x683941, [0, 3.582, -1.64], [15.28, 0.208, 8.32])
  g.block(burgundy, [0, 3.88, 2.162], [14.56, 0.62, 0.324])
  for (let i = -3; i <= 3; i++) {
    if (i === 0) {
      g.block(teal, [0, 1.414, 1.871], [1.386, 2.532, 0.169])
      windowPane(g, 0, 1.925, 1.982, 1.141, 1.346, ivory, true)
      continue
    }
    windowPane(g, 2.025 * i, 1.97, 1.846, 1.292, 1.609, ivory, i === -1 || i === 3)
  }
  g.block(burgundy, [0, 4.842, 2.087], [12, 2.382, 0.36])
  g.block(ivory, [0, 4.842, 2.293], [11.778, 2.139, 0.109])
  letters(g, 'CLOWN MOTEL', 0, 5.139, 2.36, 0.755, burgundy)
  letters(g, 'OFFICE', 0, 4.207, 2.36, 0.463, teal)
  for (const x of [-5.164, 5.164]) {
    g.block(0x263e76, [x, 4.691, 2.312], [0.695, 1.376, 0.172])
    for (const side of [-1, 1]) {
      g.block(red, [x + 0.368 * side, 4.039, 2.448], [0.537, 0.216, 0.197])
      g.oval(red, [x + 0.503 * side, 5.674, 2.452], [0.324, 0.401, 0.245])
      g.rod(red, [x + 0.185 * side, 4.972, 2.452], [x + 0.65 * side, 4.71, 2.452], 0.102)
    }
    g.oval(ivory, [x, 5.673, 2.512], [0.48, 0.536, 0.224])
    for (const dx of [-0.167, 0.167]) g.oval(dark, [x + dx, 5.814, 2.734], [0.069, 0.095, 0.051])
    g.oval(0xea252a, [x, 5.571, 2.776], [0.148, 0.15, 0.13])
    g.rod(teal, [x, 6.015, 2.52], [x + 0.137, 6.798, 2.52], 0.424, 'twig')
    g.stone(gold, [x + 0.148, 6.83, 2.525], [0.142, 0.142, 0.142])
  }
}

function hotel(g: Shapes, id: string, title: string) {
  const inn = id === 'bolt',
    floors = id === 'pahrump' ? 3 : 2
  streetLamp(g, 7.269, 5.629)
  const top = floors * 2.665
  const trim = inn ? 0x9a4426 : id === 'pahrump' ? 0x885842 : 0xc74b36
  forecourt(g, 16, 6.3)
  g.block(0xe4c69a, [0, top * 0.5 - 0.565, -2], [16, top + 1.133, 7.11])
  for (let i = 0; i < floors; i++) {
    const y = i * 2.665
    for (const x of [-6.9, -4.89, -2.89, 2.89, 4.89, 6.9]) {
      windowPane(g, x, 1.55 + y, 1.594, 1.106, 1.33, 0x705246, inn && x > 0 && i === 1)
      if (!i) g.block(0x976c53, [x, 0.431, 1.651], [1.969, 0.501, 0.186])
    }
    g.block(trim, [0, 2.664 + y, -1.93], [16.396, 0.156, 7.43])
  }
  g.block(0xe2bd8e, [0, top * 0.5 + 0.787, 1.767], [5.162, top + 1.36, 0.719])
  if (floors === 3) for (const side of [-1, 1]) windowPane(g, side * 1.036, 4.41, 2.175, 1.32, 1.61, wood)
  g.block(trim, [0, top + 1.578, 1.767], [5.562, 0.227, 1.01])
  for (const side of [-1, 1]) {
    windowPane(g, side * 0.604, 1.317, 2.17, 1.13, 2.306, ivory, true)
    g.block(ivory, [side * 2.287, 1.566, 4.386], [0.386, 3, 0.447])
    g.block(trim, [side * 2.287, 0.526, 4.386], [0.586, 1, 0.621])
    g.block(teal, [side * 2.287, 2.96, 4.386], [0.585, 0.31, 0.618])
  }
  g.block(trim, [0, 3.164, 3.62], [6.23, 0.342, 3.671])
  for (let i = 0; i < 16; i++) paint(g, gold, (i - 7.5) * 0.372, 3.16, 5.468, 0.109, 0.104)
  if (inn) {
    for (let i = -17; i <= 17; i++) paint(g, 0xffde8f, i * 0.448, top, 1.793, 0.142, 0.102)
    plaque(g, 'LONGSTREET', 0, 5.66, 2.222, 6.77, 1.082, 0x97311d, 0xffd361)
    plaque(g, 'INN - CASINO', 0, 4.687, 2.24, 5.64, 0.723, 0x5f2924, ivory)
  } else {
    plaque(g, title, 0, top + 0.544, 2.227, 6.746, 1.257, id === 'pahrump' ? 0x257a70 : trim)
    plaque(g, id === 'pahrump' ? 'HOTEL' : 'CASINO', 0, top - 0.521, 2.22, 4.24, 0.78, wood, gold)
  }
}

function blockFront(g: Shapes, x: number, z: number, w: number, h: number, body: number, trim: number) {
  g.block(body, [x, h * 0.5 - 1.168, z - 3], [w, h + 2.337, 6])
  g.block(trim, [x, h, z - 2.86], [w + 0.251, 0.251, 6.358])
  g.block(trim, [x, 2.807, z + 0.52], [w + 0.2, 0.256, 1.659])
  for (let i = 0; i < 4; i++) {
    const dx = x + (i - 1.5) * w * 0.235
    windowPane(g, dx, 1.362, z + 0.076, w * 0.196, 1.86, trim)
    if (h > 5.3) windowPane(g, dx, 4.3, z + 0.076, w * 0.136, 1.432, trim)
  }
  g.block(wood, [x + w * 0.352, 1.19, z + 0.267], [1.213, 2.43, 0.15])
  paint(g, glass, x + w * 0.352, 1.59, z + 0.366, 0.95, 1.239)
}

function goldfieldHotel(g: Shapes) {
  // The thrift stalls and the red masonry hotel appear in successive cuts.
  const x = 10.842,
    z = -1.641
  blockFront(g, x, z, 10.695, 9.815, 0x964934, 0xd7bca7)
  for (const dx of [-3.796, -1.261, 1.261, 3.796]) {
    windowPane(g, x + dx, 7.119, z + 0.061, 1.09, 1.665, 0x6c4c43)
    g.block(0xba8267, [x + dx + 0.92, 5.894, z + 0.065], [0.21, 6.345, 0.238])
  }
  for (const y of [5.879, 9.441]) g.block(0xc08564, [x, y, z + 0.078], [10.821, 0.18, 0.423])
  plaque(g, 'HOTEL', x, 8.97, z + 0.237, 5.892, 1.121, 0x9f4c32)
  for (let i = 0; i < 5; i++) g.block(0xd7bca7, [x + (i - 2) * 2.39, 1.393, z + 0.791], [0.361, 2.914, 0.378])
}

export function streetLamp(g: Shapes, x: number, z: number) {
  g.block(steel, [x, 2.029, z], [0.109, 5.266, 0.108])
  g.block(steel, [x, 4.116, z], [1.223, 0.105, 0.116])
  for (const side of [-1, 1]) {
    g.stone(0xf9d892, [x + side * 0.519, 4.441, z], [0.213, 0.359, 0.211])
    g.block(dark, [x + side * 0.519, 4.729, z], [0.272, 0.089, 0.287])
  }
}

function street(g: Shapes, stop: Stop) {
  const mineTown = stop.id === 'tonopah' || stop.id === 'hawthorne'
  const old = stop.feature === 'ghost' || stop.feature === 'thrift'
  const office = stop.id === 'crystal'
  const paintwork = old ? 0xa26c47 : mineTown ? 0xb86544 : office ? 0x7e908c : 0xd9ccb1
  const trim = old ? wood : mineTown ? 0xe4ccaa : office ? ivory : rust
  blockFront(g, -8.671, -7.92, 7.82, old ? 3.28 : 5.74, old ? 0x82614d : 0xbba381, wood)
  if (stop.id === 'goldfield') goldfieldHotel(g)
  else blockFront(g, 8.638, -2.94, 6.969, old ? 4.74 : 3.74, old ? 0x80523b : 0xe6bd8f, trim)
  if (!old) forecourt(g, 12, 4.51)
  blockFront(g, 0, 1.47, 10.95, mineTown ? 6.4 : 4.04, paintwork, trim)
  const heading = stop.name.toUpperCase()
  plaque(
    g,
    heading,
    0,
    mineTown ? 6.008 : 4.081,
    1.821,
    8.62,
    1.14,
    old ? wood : mineTown ? 0xdba848 : teal,
    mineTown ? wood : ivory,
  )
  if (old) {
    g.block(wood, [0, -0.302, 2.89], [11.42, 1.12, 3.236])
    for (const x of [-5.18, -2.7, 2.7, 5.18]) {
      g.block(wood, [x, 1.497, 3.559], [0.179, 2.748, 0.186])
      g.block(0x8b5a38, [x + 0.239, 2.467, 3.559], [0.798, 0.141, 0.147], [0, 0, 0.862])
    }
    g.block(0x665449, [0, 2.993, 2.671], [11.472, 0.176, 3.285], [0.153, 0, 0])
    plaque(
      g,
      stop.feature === 'thrift' ? 'THRIFT' : stop.id === 'goldpoint' ? 'SALOON' : 'NEVADA',
      0,
      2.543,
      4.248,
      4.816,
      0.787,
      0xbd945f,
      wood,
    )
    if (stop.feature === 'thrift') {
      // Clothing rail and outdoor stall at 17:42.
      for (const x of [-4.209, -1.994]) g.block(steel, [x, 1.167, 4.376], [0.078, 1.941, 0.078])
      g.block(steel, [-3.101, 2.124, 4.376], [2.31, 0.085, 0.085])
      for (let i = 0; i < 9; i++) {
        const c = [teal, 0xce786f, 0x826d82, ivory, dark][i % 5]
        const x = -4.026 + 0.233 * i
        g.block(c, [x, 1.345, 4.376], [0.219, 1.293 - (i % 3) * 0.159, 0.477])
        g.rod(steel, [x, 1.811, 4.376], [x, 2.119, 4.376], 0.021)
      }
      g.block(0xad7883, [3.39, 0.541, 4.211], [2.3, 0.979, 1.451])
      for (let i = 0; i < 7; i++) g.block(i % 2 ? ivory : steel, [2.557 + i * 0.28, 1.174, 4.61], [0.197, 0.291, 0.213])
    } else {
      if (stop.id === 'mina') {
        roof(g, 8.654, -5.972, 5.931, 7.208, 6.847, 0x857464)
        g.block(0x714935, [9.064, 1.599, -2.481], [4.135, 3.364, 0.281])
        for (const side of [-1, 1])
          g.block(0xb38d6c, [9.064, 1.555, -2.289], [5.01, 0.153, 0.131], [0, 0, side * 0.677])
      }
      flagpole(g, 5.828, 0.193)
      for (const x of [-4.21, -3.49, 4.67]) {
        g.disc(0x855538, [x, 0.642, 3.731], 0.338, 0.833)
        for (const y of [0.339, 0.951]) g.disc(dark, [x, y, 3.731], 0.35, 0.056)
      }
    }
  } else if (mineTown) {
    streetLamp(g, 5.52, 3.971)
    plaque(g, stop.id === 'tonopah' ? 'NEVADA' : 'CAFE', 0, 2.937, 2.858, 5.02, 0.833, wood)
  }
}

export function town(g: Shapes, stop: Stop) {
  switch (stop.feature) {
    case 'diner':
      beatty(g)
      break
    case 'market':
      market(g)
      break
    case 'workshop':
      workshop(g)
      break
    case 'motel':
      hotel(g, stop.id, stop.name.toUpperCase())
      break
    case 'clown':
      clownOffice(g)
      break
    default:
      street(g, stop)
  }
}
