import * as T from 'three'
import { group, halfPi, Shapes, tau, type Point } from './shapes'

const sides = [-1, 1]
const white = 0xf8f8f3,
  orange = 0xec4924,
  amber = 0xff9f30,
  tail = 0xd62925
const trim = 0x24262a,
  steel = 0x898f91,
  silver = 0xc7cccb,
  lamp = 0xfff2d3
const sand = 0xe7cba1,
  sage = 0x8c997d

// Radius, offset along the axle and new paint. Kenney Car Kit 3.1,
// delivery.obj (CC0). See public/licenses/michael-transfer.
export function runningGear(
  g: Shapes,
  roadTyres: boolean,
  front: number,
  rear: number,
  rim = roadTyres ? 0xf0f0e9 : 0xb7b5ad,
) {
  const profile = [
    [0.04639, -0.15, trim],
    [0.255, -0.15, trim],
    [0.3, -0.05, 0x38363a],
    [0.3, 0.05, 0x38363a],
    [0.255, 0.15, trim],
    [0.157, 0.15, trim],
    [0.15433, 0.15, rim],
    [0.10913, 0.15, rim],
    [0.09857, 0.1, steel],
    [0.06024, 0.1, steel],
    [0.04639, 0.15, silver],
  ]
  const wheel = new T.LatheGeometry(
    profile.map(([r, offset]) => new T.Vector2(r, offset)),
    24,
  )
  const colors = profile.flatMap(([, , color]) => new T.Color(color).toArray())
  wheel.setAttribute('color', new T.Float32BufferAttribute(Array(25).fill(colors).flat(), 3))
  const hole = new T.CircleGeometry(0.016, 8)
  const radius = roadTyres ? 0.36 : 0.385
  const scale: Point = [radius / 0.3, 0.84, radius / 0.3]
  g.block(trim, [0, 0.425, (front + rear) / 2], [1.3, 0.27, rear - front + 0.91])
  for (const z of [front, rear]) {
    g.disc(trim, [0, radius, z], 0.072, 1.67, [0, 0, halfPi])
    for (const side of sides) {
      g.block(trim, [side * 0.681, 0.585, z], [0.084, 0.41, 0.956])
      g.solid(wheel, 0xffffff, [side * 0.856, radius, z], scale, [0, 0, -side * halfPi])
      g.disc(steel, [side * 0.856, radius, z], radius * 0.16, 0.267, [0, 0, halfPi])
      g.disc(trim, [side * 0.987, radius, z], 0.039, 0.022, [0, 0, halfPi])
      for (let i = 0; i < 10; i++) {
        const a = (i * tau) / 10
        g.solid(
          hole,
          trim,
          [side * 0.984, radius + 0.436 * radius * Math.sin(a), z + 0.436 * radius * Math.cos(a)],
          [1, 1, 1],
          [0, side * halfPi, 0],
        )
      }
      g.block(trim, [0.85 * side, 0.34, z + 0.46], [0.285, 0.32, 0.025])
    }
  }
  wheel.dispose()
  hole.dispose()
}

// Side elevations are drawn in metres as [z, height], looking across X.
type Profile = [number, number][]
export function section(g: Shapes, color: number, points: Profile, width: number, x = 0, bevel = 0) {
  const shape = new T.Shape(points.map(([z, y]) => new T.Vector2(-z, y)))
  const body = new T.ExtrudeGeometry(shape, {
    depth: width - 2 * bevel,
    bevelEnabled: bevel > 0,
    bevelSegments: 1,
    bevelSize: bevel,
    bevelThickness: bevel,
  })
  g.solid(body, color, [x - width / 2 + bevel, 0, 0], [1, 1, 1], [0, halfPi, 0])
  body.dispose()
}

export function arch(axle: number, radius: number, base: number): Profile {
  const points: Profile = []
  const spread = Math.acos((base - radius) / 0.47)
  for (let i = 0; i <= 12; i++) {
    const a = (i / 6 - 1) * spread
    points.push([axle + 0.5 * Math.sin(a), radius + 0.47 * Math.cos(a)])
  }
  return points
}

// Split the pickup's painted panels at oblique planes so the same soft
// spray stripes wrap over the hood, roof and bed without a texture.
function camouflage(g: Shapes) {
  const stops = [-2.42, -1.37, -0.27, 0.85, 2.22, 3.19].flatMap((center) => [
    center - 0.26,
    center - 0.15,
    center + 0.15,
    center + 0.26,
  ])
  const phase: number[] = []
  const paint = new T.Color()
  const normal = new T.Vector3()
  for (let i = 0; i < g.p.length; i += 3) {
    phase.push(g.p[i + 2] + 0.42 * g.p[i + 1] + 0.14 * g.p[i])
  }
  const faces = g.i
  g.i = []
  for (let i = 0; i < faces.length; i += 3) {
    let panel = faces.slice(i, i + 3)
    for (const stop of stops) {
      if (panel.every((id) => phase[id] >= stop)) continue
      if (panel.every((id) => phase[id] <= stop)) break
      const left: number[] = [],
        right: number[] = []
      for (let j = 0; j < panel.length; j++) {
        const a = panel[j],
          b = panel[(j + 1) % panel.length]
        if (phase[a] <= stop) left.push(a)
        if (phase[a] >= stop) right.push(a)
        if ((phase[a] - stop) * (phase[b] - stop) >= 0) continue
        const t = (stop - phase[a]) / (phase[b] - phase[a])
        const lerp = (array: number[], axis: number) => T.MathUtils.lerp(array[3 * a + axis], array[3 * b + axis], t)
        const index = g.point(lerp(g.p, 0), lerp(g.p, 1), lerp(g.p, 2), sand)
        normal
          .set(lerp(g.n, 0), lerp(g.n, 1), lerp(g.n, 2))
          .normalize()
          .toArray(g.n, index * 3)
        phase.push(stop)
        left.push(index)
        right.push(index)
      }
      for (let j = 2; j < left.length; j++) g.face(left[0], left[j - 1], left[j])
      panel = right
    }
    for (let j = 2; j < panel.length; j++) g.face(panel[0], panel[j - 1], panel[j])
  }
  const green = new T.Color(sage)
  phase.forEach((p, i) => {
    const edge = stops.findIndex((stop) => stop >= p)
    let fade = 0
    if (edge % 4 === 2) fade = 1
    if (edge % 4 === 1) fade = (p - stops[edge - 1]) / 0.11
    if (edge % 4 === 3) fade = (stops[edge] - p) / 0.11
    paint
      .setHex(sand)
      .lerp(green, fade)
      .toArray(g.c, i * 3)
  })
}

function cab(g: Shapes, rental: boolean, front: number, rear: number) {
  const nose = rental ? -2.99 : -2.59
  const cowl = rental ? -2.06 : -1.24
  const pillar = rental ? -1.4 : -0.83
  const back = rental ? -0.39 : 0.26
  const roof = rental ? 2.02 : 1.83
  const color = rental ? white : sand

  section(
    g,
    color,
    [
      [nose, 0.46],
      ...arch(front, rental ? 0.36 : 0.385, 0.46),
      [back, 0.46],
      [back, 1.18],
      [cowl, 1.18],
      [nose + 0.1, 1.03],
      [nose, 0.98],
    ],
    1.93,
    0,
    0.024,
  )
  section(
    g,
    color,
    [
      [cowl - 0.02, 1.16],
      [back, 1.16],
      [back - 0.035, roof - 0.06],
      [pillar + 0.04, roof - 0.06],
      [pillar, roof - 0.085],
    ],
    1.89,
    0,
    0.03,
  )
  g.soft(color, [0, roof - 0.06, (pillar + back) / 2], [1.89, 0.12, back - pillar + 0.028], 0.057)
  g.soft(color, [0, 1.105, (nose + cowl) / 2 + 0.04], [1.73, 0.1, cowl - nose - 0.02], 0.041, [
    -Math.atan(0.15 / (cowl - nose)),
    0,
    0,
  ])
  if (!rental) {
    for (const side of sides) {
      section(
        g,
        color,
        [[0.35, 0.46], ...arch(rear, 0.385, 0.46), [2.58, 0.46], [2.58, 1.19], [0.35, 1.19]],
        0.17,
        side * 0.88,
        0.02,
      )
    }
    g.soft(color, [0, 0.954, 2.555], [1.84, 0.5, 0.12], 0.025)
    camouflage(g)
  }

  // Raked glass and a thin dark rubber seal. Sky colours lighten toward the roof.
  const angle = Math.atan((pillar - cowl) / (roof - 1.245))
  const z = (pillar + cowl) / 2 - 0.055
  const y = (roof + 1.075) / 2
  const length = Math.hypot(pillar - cowl, roof - 1.245) - 0.05
  const glass = g.p.length
  g.block(trim, [0, y, z], [1.765, length, 0.058], [angle, 0, 0])
  g.block(0x406078, [0, y + 0.017, z - 0.026], [1.697, length - 0.055, 0.058], [angle, 0, 0])
  if (!rental) g.block(0x324654, [0, 1.467, 0.268], [1.55, 0.425, 0.044])
  for (const side of sides) {
    section(
      g,
      trim,
      [
        [cowl + 0.045, 1.19],
        [back - 0.103, 1.19],
        [back - 0.14, roof - 0.093],
        [pillar, roof - 0.093],
      ],
      0.024,
      0.95 * side,
    )
    section(
      g,
      0x355067,
      [
        [cowl + 0.11, 1.222],
        [back - 0.141, 1.222],
        [back - 0.175, roof - 0.13],
        [pillar + 0.021, roof - 0.13],
      ],
      0.026,
      0.961 * side,
    )
  }
  for (let i = glass; i < g.p.length; i += 3) {
    const shade = 0.38 + (1.47 * (g.p[i + 1] - 1.2)) / (roof - 1.2)
    for (let j = 0; j < 3; j++) g.c[i + j] *= shade
  }

  // The van has two mirror panes and an extended arm on each side.
  for (const side of sides) {
    const mirror = side * (rental ? 1.17 : 1.062)
    const height = rental ? 1.413 : 1.36
    g.rod(trim, [side * 0.94, 1.181, cowl + 0.145], [mirror, height - 0.06, cowl + 0.19], 0.026)
    g.soft(rental ? trim : silver, [mirror, height, cowl + 0.19], [0.19, rental ? 0.35 : 0.201, 0.09], 0.03)
    g.block(0xa4c0ca, [mirror, height + (rental ? 0.04 : 0), cowl + 0.238], [0.161, rental ? 0.23 : 0.154, 0.013])
    if (rental) g.block(0x77909d, [mirror, height - 0.12, cowl + 0.238], [0.157, 0.063, 0.014])
    g.block(trim, [side * 0.979, 1.052, back - 0.204], rental ? [0.037, 0.173, 0.069] : [0.037, 0.038, 0.159])
    g.block(trim, [side * 0.969, 0.809, back - 0.051], [0.013, 0.7, 0.014])
    g.block(rental ? trim : steel, [side * 0.964, 0.473, (front + 0.5 + back) / 2], [0.073, 0.088, back - front - 0.5])
    g.rod(trim, [side * 0.045, 1.222, cowl - 0.118], [side * 0.73, 1.25, cowl - 0.088], 0.012)
  }

  g.soft(rental ? trim : silver, [0, 0.51, nose - 0.02], [1.977, 0.212, 0.18], 0.046)
  g.block(rental ? trim : silver, [0, 0.785, nose - 0.016], [1.885, 0.38, 0.073])
  g.block(trim, [0, 0.789, nose - 0.056], [1.12, 0.314, 0.026])
  for (const row of [-1, 0, 1])
    g.block(rental ? steel : silver, [0, 0.789 + 0.087 * row, nose - 0.072], [1.11, rental ? 0.014 : 0.029, 0.02])
  g.block(steel, [0, 0.787, nose - 0.085], [0.143, 0.076, 0.026])
  g.block(lamp, [0, 0.515, nose - 0.109], [0.305, 0.144, 0.01])
  for (const side of sides) {
    g.block(trim, [side * 0.756, 0.787, nose - 0.055], [0.374, 0.317, 0.05])
    g.block(lamp, [side * 0.746, 0.852, nose - 0.069], [0.298, 0.14, 0.04])
    g.block(amber, [side * 0.766, 0.708, nose - 0.074], [0.333, 0.083, 0.043])
    g.block(amber, [side * 0.956, 0.708, nose + 0.012], [0.034, 0.083, 0.168])
    g.block(lamp, [side * 0.956, 0.852, nose - 0.001], [0.034, 0.14, 0.126])
    g.block(silver, [side * 0.813, 0.852, nose - 0.088], [0.017, 0.145, 0.012])
  }
}

function pickupBed(g: Shapes, rear: number) {
  g.block(0x4f514d, [0, 0.672, 1.426], [1.656, 0.139, 2.257])
  for (let rib = -6; rib <= 6; rib++) g.block(0x636360, [rib * 0.12, 0.75, 1.384], [0.037, 0.024, 2.21])
  for (const side of sides) {
    g.soft(0x5d5e55, [side * 0.721, 0.82, rear], [0.259, 0.252, 0.872], 0.076)
    g.block(steel, [side * 0.973, 0.545, (rear + 0.34 - 0.477) / 2], [0.018, 0.096, rear - 0.34 - 0.477])
    g.block(steel, [side * 0.973, 0.545, (rear + 2.58 + 0.477) / 2], [0.018, 0.096, 2.58 - rear - 0.477])
    g.block(tail, [side * 0.9, 0.901, 2.596], [0.157, 0.371, 0.073])
    g.block(lamp, [side * 0.9, 0.865, 2.634], [0.138, 0.065, 0.008])
  }
  // Shallow cross-bed toolbox visible behind the driver.
  g.soft(0x626769, [0, 1, 0.571], [1.626, 0.479, 0.426], 0.025)
  g.block(silver, [0, 1.247, 0.571], [1.821, 0.078, 0.459])
  g.block(trim, [0, 1.141, 0.788], [0.23, 0.063, 0.017])
  g.block(trim, [0, 1.092, 2.622], [0.26, 0.071, 0.027])
  g.soft(silver, [0, 0.56, 2.61], [1.97, 0.154, 0.188], 0.032)
  g.block(trim, [0, 0.644, 2.616], [1.873, 0.02, 0.144])
  g.block(lamp, [0, 0.548, 2.699], [0.299, 0.126, 0.008])
  g.block(trim, [-0.968, 0.788, 2.277], [0.018, 0.188, 0.15])
  g.block(sage, [-0.975, 0.788, 2.277], [0.015, 0.171, 0.134])
}

// An original Sierra sunset in place of the fleet's printed artwork.
function graphics(g: Shapes, side: number) {
  function decal(x: number, tint: number, points: Profile) {
    const shape = new T.Shape(points.map(([z, y]) => new T.Vector2(-side * z, y)))
    const sheet = new T.ShapeGeometry(shape)
    g.solid(sheet, tint, [x * side, 0, 0], [1, 1, 1], [0, side * halfPi, 0])
    sheet.dispose()
  }
  decal(0.97, orange, [
    [-2.43, 0.773],
    [-1.774, 1.043],
    [-0.722, 1.052],
    [-1.451, 0.976],
    [-0.58, 0.955],
    [-1.385, 0.865],
    [-0.578, 0.828],
    [-1.213, 0.749],
    [-1.513, 0.585],
    [-1.696, 0.854],
    [-2.01, 0.892],
  ])
  decal(1.044, orange, [
    [-0.274, 1.67],
    [1.743, 1.67],
    [1.806, 2.17],
    [-0.274, 2.17],
  ])
  decal(1.044, 0x84a946, [
    [-0.061, 0.963],
    [0.63, 1.097],
    [0.571, 1.433],
    [-0.118, 1.307],
  ])
  decal(1.048, white, [
    [0.516, 1.178],
    [0.263, 1.132],
    [0.278, 1.073],
    [-0.013, 1.154],
    [0.228, 1.333],
    [0.24, 1.264],
    [0.493, 1.311],
  ])
  decal(1.05, 0x7bb6c1, [
    [1.462, 1.432],
    [2.655, 1.218],
    [2.768, 2.397],
    [1.673, 2.521],
  ])
  g.disc(0xffcb60, [1.055 * side, 2.211, 2.04], 0.196, 0.006, [0, 0, halfPi])
  decal(1.063, 0x395161, [
    [1.46, 1.514],
    [1.8, 1.932],
    [1.97, 1.841],
    [2.402, 2.284],
    [2.796, 1.742],
    [2.717, 1.29],
    [2.212, 1.198],
  ])
  decal(1.067, white, [
    [2.119, 1.981],
    [2.401, 2.287],
    [2.579, 2.044],
    [2.41, 2.121],
    [2.352, 2.017],
    [2.312, 2.098],
  ])
  decal(1.071, 0xcb7144, [
    [1.274, 1.577],
    [1.806, 1.658],
    [2.451, 1.351],
    [2.78, 1.591],
    [2.697, 1.158],
    [1.789, 1.112],
  ])
}

function movingBox(g: Shapes, rear: number) {
  g.soft(white, [0, 1.748, 1.295], [2.078, 1.816, 3.21], 0.04)
  g.soft(silver, [0, 2.663, 1.295], [2.099, 0.091, 3.227], 0.034)
  g.block(orange, [0, 2.256, -0.315], [2.022, 0.142, 0.029])
  for (const side of sides) {
    g.block(0xb5babc, [side * 0.995, 2.701, 1.295], [0.041, 0.014, 3.16])
    section(
      g,
      white,
      [[-0.31, 0.546], ...arch(rear, 0.36, 0.546), [2.9, 0.546], [2.9, 0.858], [-0.31, 0.858]],
      0.237,
      0.918 * side,
    )
    for (const z of [-0.292, 2.895]) g.block(silver, [1.012 * side, 1.599, z], [0.075, 2.117, 0.054])
    g.block(silver, [1.025 * side, 0.572, (rear - 0.466 - 0.31) / 2], [0.041, 0.052, rear - 0.466 + 0.31])
    g.block(silver, [1.025 * side, 0.572, (rear + 0.466 + 2.9) / 2], [0.041, 0.052, 2.9 - rear - 0.466])
    g.block(amber, [1.048 * side, 0.68, -0.173], [0.019, 0.042, 0.112])
    g.block(tail, [1.048 * side, 0.68, 2.701], [0.019, 0.042, 0.112])
    graphics(g, side)
  }

  // Closed roll-up door, recessed runners, latch, reflectors and rear step.
  g.block(steel, [0, 1.633, 2.898], [1.852, 1.951, 0.053])
  g.block(0xe4e5df, [0, 1.632, 2.927], [1.771, 1.825, 0.03])
  for (let i = 1; i <= 8; i++) g.block(silver, [0, 0.713 + 0.204 * i, 2.945], [1.765, 0.011, 0.009])
  g.block(orange, [0, 2.2, 2.954], [1.775, 0.262, 0.015])
  g.block(trim, [0, 0.586, 2.854], [2.035, 0.238, 0.2])
  g.block(silver, [0, 0.396, 2.967], [2.009, 0.109, 0.274])
  g.block(steel, [0, 0.458, 2.993], [1.769, 0.018, 0.183])
  for (let i = -5; i <= 5; i++) g.block(i % 2 ? tail : white, [0.17 * i, 0.397, 3.099], [0.163, 0.039, 0.01])
  g.block(steel, [0, 0.813, 2.96], [0.074, 0.304, 0.048])
  g.block(trim, [0.127, 0.849, 2.98], [0.335, 0.044, 0.042])
  g.block(lamp, [-0.524, 0.591, 2.956], [0.299, 0.136, 0.012])
  for (const side of sides) {
    g.block(trim, [0.969 * side, 0.849, 2.934], [0.106, 0.32, 0.056])
    g.block(tail, [0.969 * side, 0.904, 2.961], [0.089, 0.173, 0.02])
    g.block(lamp, [0.969 * side, 0.753, 2.961], [0.089, 0.077, 0.02])
    for (const y of [1.255, 1.889, 2.403]) g.block(tail, [0.966 * side, y, 2.928], [0.052, 0.159, 0.02])
  }
  for (const x of [-0.941, -0.165, 0, 0.165, 0.941]) {
    g.block(tail, [x, 2.63, 2.923], [0.096, 0.045, 0.037])
    g.block(amber, [x, 2.624, -0.321], [0.096, 0.045, 0.037])
  }
}

/** Ground-centred in metres. Like the mowers, the cab faces local −Z. */
export function truck(parent: T.Group, kind: 'rental' | 'pickup'): T.Group {
  const rental = kind === 'rental'
  const front = rental ? -2.14 : -1.76
  const rear = rental ? 1.827 : 1.597
  const root = group(parent, rental ? 'Moving truck' : 'Water donor pickup')
  const g = new Shapes()
  cab(g, rental, front, rear)
  runningGear(g, rental, front, rear)
  if (rental) movingBox(g, rear)
  else pickupBed(g, rear)
  g.mesh(root.name + ' body', root, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.59, metalness: 0.1 }))
  return root
}
