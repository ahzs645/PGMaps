/** Details from the 38:24–38:52 montage. Keep the four roadside sets
 * on a compressed boulevard, independent of the locations of the map pins. */
import * as T from 'three'
import { station } from '../core/route'
import { boulevard, center, roadWidth } from '../core/trail'
import { indexOf } from '../core/trip'
import { letters, paint } from './buildings'
import { halfPi, Shapes, tau, type Point } from './shapes'

const ivory = 0xffedcb,
  steel = 0x847d71,
  goldPaint = 0xffc246

function welcome(g: Shapes) {
  const turquoise = 0x185678,
    gold = 0xffb323,
    blue = 0x175094,
    scarlet = 0xe32022
  for (const side of [-1, 1]) {
    g.block(turquoise, [side * 2.32, 2.21, 0], [0.23, 5.18, 0.28])
    g.block(turquoise, [side * 1.73, 4.58, 0], [1.424, 0.221, 0.28])
  }
  // Rounded diamond, yellow chase bulbs, and a letter on each silver coin.
  const diamond = (radius: number, height: number, c: number, z: number) => {
    const shape = new T.Shape()
    shape.moveTo(0, height)
    for (const side of [-1, 1]) {
      const dir = side * radius
      const v = -side * height
      shape.lineTo(dir * 0.82, v * 0.31)
      shape.quadraticCurveTo(dir * 0.996, v * 0.234, dir * 0.996, 0)
      shape.quadraticCurveTo(dir * 0.996, -v * 0.234, dir * 0.82, -v * 0.31)
      shape.lineTo(0, -v)
    }
    const mesh = new T.ExtrudeGeometry(shape, { depth: 0.052, bevelEnabled: false, curveSegments: 6 })
    g.solid(mesh, c, [0, 3.39, z], [1, 1, 1])
    mesh.dispose()
  }
  diamond(3.19, 1.79, gold, 0.14)
  diamond(3.035, 1.628, 0xfff9e9, 0.205)
  for (const u of [-1, 1])
    for (const v of [-1, 1])
      for (let i = 1; i <= 12; i++) {
        const f = i / 12
        g.block(
          0xfffba3,
          [u * 2.602 * f, 3.39 + v * (1 - 0.69 * f) * 1.713, 0.211],
          [0.082, 0.082, 0.024],
          [0, 0, 0.785],
        )
      }
  for (const [i, c] of [...'WELCOME'].entries()) {
    const x = (i - 3) * 0.493
    g.disc(steel, [x, 4.39, 0.237], 0.256, 0.14, [halfPi, 0, 0])
    g.disc(0xfffbee, [x, 4.39, 0.311], 0.229, 0.066, [halfPi, 0, 0])
    letters(g, c, x, 4.39, 0.37, 0.272, scarlet)
  }
  letters(g, 'TO', -1.52, 3.938, 0.305, 0.194, blue)
  const heading = g.p.length
  letters(g, 'FABULOUS', 0.287, 3.934, 0.305, 0.279, blue)
  // The little blue lettering slopes right across the white enamel.
  for (let i = heading; i < g.p.length; i += 3) g.p[i] += (g.p[i + 1] - 3.94) * 0.43
  letters(g, 'LAS VEGAS', 0, 3.31, 0.305, 0.524, scarlet)
  letters(g, 'NEVADA', 0, 2.611, 0.305, 0.237, blue)
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4,
      r = i % 2 ? 0.59 : 0.892
    g.rod(scarlet, [0, 5.28, 0.26], [Math.cos(a) * r, 5.28 + Math.sin(a) * r, 0.26], 0.128, 'twig')
  }
  g.disc(0xffc136, [0, 5.28, 0.351], 0.221, 0.116, [halfPi, 0, 0])
}

function sphere(g: Shapes) {
  // Red LED wrap from 38:30. Bands are vertex colours on the sphere itself
  // so even distant rows retain their curvature without coplanar seams.
  const globe = new T.SphereGeometry(1, 56, 52)
  const tints = []
  const rgb = new T.Color()
  const p = globe.attributes.position
  for (let i = 0; i < p.count; i++) {
    // Warp latitude, keeping vertices on the sphere. Whole LED rows form
    // the waves, so the light stripe has a smooth edge around the sides.
    const ring = Math.floor(i / 57)
    const lat = Math.PI * (0.5 - ring / 52)
    const lon = ((i % 57) * tau) / 56
    const wave = lat + Math.cos(5 * lon) * 0.155 * Math.cos(lat)
    const r = Math.cos(wave)
    p.setXYZ(i, -r * Math.cos(lon), Math.sin(wave), r * Math.sin(lon))
    rgb.set(Math.abs(ring - 24) < 2 ? 0xffe1cf : 0xbd1833)
    rgb.multiplyScalar((ring % 2 ? 0.87 : 1.18) * (1 + Math.max(0, lat) * 0.72))
    tints.push(rgb.r, rgb.g, rgb.b)
  }
  globe.setAttribute('normal', p.clone())
  globe.setAttribute('color', new T.Float32BufferAttribute(tints, 3))
  g.solid(globe, 0xffffff, [0, 5.84, 0], [9.45, 9.45, 9.45])
  globe.dispose()
  g.disc(0x584951, [0, 0.49, 0], 8.38, 1.197)
  g.disc(0xaba391, [0, 0.106, 0], 9.596, 0.379)
  for (const side of [-1, 1]) {
    const h = side > 0 ? 14 : 11
    g.block(0xcba77f, [side * 12, 5, -6], [6, h, 5])
    for (let i = 0; i < h * 0.5 + 4; i++) g.block(0x255369, [side * 12, i + 0.84, -3.46], [5.9, 0.69, 0.096])
    g.block(0xe1d2b5, [side * 12, 5, -3.37], [0.25, 9.88, 0.27])
  }
}

function luxor(g: Shapes) {
  const pyramid = new T.ConeGeometry(22, 22, 4)
  g.solid(pyramid, 0x20384a, [0, 11, 0], [1, 1, 1], [0, 0.7854, 0])
  pyramid.dispose()
  for (let i = 1; i < 22; i++) {
    const span = 15.565 * (1 - i / 22)
    for (const side of [-1, 1]) {
      g.block(0x425c6a, [0, i, span * side], [span * 2, 0.075, 0.189])
      g.block(0x425c6a, [span * side, i, 0], [0.189, 0.075, span * 2])
    }
  }
  g.block(0xd0a26d, [0, 0.165, 16], [13.79, 0.413, 3.65])
  g.block(0x514745, [0, 1.27, 16], [9.42, 2.32, 1.35])
  g.block(0xe5ceb4, [0, 2.997, 16], [12, 2, 1.35])
  letters(g, 'LUXOR', 0, 3.037, 16.769, 1.166, 0x334655)
  for (const side of [-1, 1]) {
    for (let j = 0; j < 4; j++) {
      g.block(j === 3 ? 0xa17146 : 0xd6b07d, [side * 4.971, 0.8 + j * 0.94, 16.09], [3.398 - j * 0.284, 0.974, 1.666])
    }
    for (const x of [1.976, 3.157]) g.block(0xcdaa7b, [x * side, 1.18, 16.75], [0.488, 2.27, 0.524])
  }
  const obelisk = new T.CylinderGeometry(0.281, 0.638, 9.46, 4)
  g.solid(obelisk, 0xe6c185, [9.687, 4.731, 15.63], [1, 1, 1], [0, 0.785, 0])
  obelisk.dispose()
  g.rod(goldPaint, [9.687, 9.42, 15.63], [9.687, 10.137, 15.63], 0.301, 'twig')
  g.block(0xbe8e58, [9.687, 0.66, 15.63], [1.937, 1.36, 1.937])
}

function rio(g: Shapes) {
  g.block(0x60334b, [0, 2.3, 0], [2.73, 5.216, 1.34])
  g.block(0xe8ac36, [0, 3.406, 0.474], [4.592, 2.65, 0.742])
  for (const side of [-1, 1]) {
    g.block(0xab682f, [side * 1.159, 1.19, 0.673], [0.083, 2.236, 0.093])
    for (let i = 0; i < 4; i++) {
      const x = side * (0.688 + i * 0.721)
      const y = 9.99 - i * 0.93
      g.rod([0x06838d, 0x622655, 0xb02c5c, 0xbe2740][i], [x, y, 0], [0, 4.48, 0.117], 0.46, 'twig')
      g.rod(i % 2 ? 0xffbd7e : ivory, [x * 1.064, y + 0.458, 0.45], [0, 4.421, 0.52], 0.05)
      const a: Point = [0, 4.69, 0.224]
      const b: Point = [side * (1.9 + i * 0.258), 5.511 + i * 0.442, 0.224]
      const c: Point = [side * (2.542 + i * 0.337), 5.285 + i * 0.36, 0.224]
      g.rod(i % 2 ? 0xdd532f : 0xda2c59, b, a, 0.202, 'taper')
      g.rod(0xdf423e, b, c, 0.202, 'twig')
    }
  }
  g.oval(0x532349, [0, 7.294, 0.56], [2.346, 1.199, 0.258])
  // Looped R and sweeping tail of the roadside name in the closing pass.
  const script = (width: number, coords: [number, number][]) => {
    const path = new T.CatmullRomCurve3(coords.map(([x, y]) => new T.Vector3(x, y, 0.96)))
    const tube = new T.TubeGeometry(path, coords.length * 3, width, 5)
    g.solid(tube, ivory, [0, 0, 0], [1, 1, 1])
    tube.dispose()
  }
  script(0.112, [
    [-1.84, 7.91],
    [-0.78, 8.03],
    [-0.06, 7.79],
    [-0.21, 7.43],
    [-0.84, 7.18],
    [0.41, 6.87],
    [1.55, 6.34],
    [1.771, 6.05],
  ])
  script(0.104, [
    [-0.77, 7.86],
    [-1.03, 7.349],
    [-1.512, 6.874],
  ])
  script(0.104, [
    [0.36, 7.667],
    [0.106, 7.314],
    [0.081, 7.186],
    [0.29, 7.126],
  ])
  g.oval(ivory, [0.621, 7.97, 0.962], [0.158, 0.13, 0.097])
  script(0.105, [
    [1.803, 7.626],
    [1.06, 7.562],
    [0.781, 7.294],
    [0.919, 7.055],
    [1.464, 7.113],
    [1.714, 7.393],
    [1.413, 7.716],
  ])
  g.disc(0xffebbf, [0, 3.586, 0.892], 0.605, 0.075, [halfPi, 0, 0])
  letters(g, 'DINING', 0, 3.572, 0.96, 0.422, 0x50304a)
  letters(g, 'FRONT DESK', 0, 2.788, 0.915, 0.188, 0x50304a)
  for (const side of [-1, 1])
    for (let j = 0; j < 4; j++) paint(g, 0xa26946, side * (1.64 + j * 0.14), 3.52, 0.924, 0.019, 1.63)
}

export function strip(g: Shapes, id: string) {
  if (id === 'vegas') welcome(g)
  else if (id === 'sphere') sphere(g)
  else if (id === 'luxor') luxor(g)
  else if (id === 'rio') rio(g)
}

// All fixtures on the street follow the same axis as the wheels. The paint
// is horizontal. Vertical objects sit beyond the travel allowed on the verge.
const at = (s: number, d: number) => center('vegas', s) + d
const kerb = 0xb3a38d,
  post = 0x244747

function pole(g: Shapes, s: number, side: number, twin: boolean) {
  const x = at(s, side * 7.04)
  const h = twin ? 8.15 : 6.67
  const iron = twin ? 0x78878f : 0x303c42
  g.rod(iron, [x, -0.08, -s], [x, h, -s], 0.13, 'taper')
  g.disc(iron, [x, 0.16, -s], 0.207, 0.372)
  for (const direction of twin ? [1, -1] : [1]) {
    const x1 = x - side * direction * 0.57,
      x2 = x - side * direction * (twin ? 1.26 : 1.94)
    g.rod(iron, [x, h - 0.43, -s], [x1, h + 0.139, -s], 0.052)
    g.rod(iron, [x1, h + 0.139, -s], [x2, h + 0.257, -s], 0.047)
    g.block(iron, [x2, h + 0.263, -s], [0.612, 0.13, 0.337])
    g.block(0xfafcea, [x2, h + 0.185, -s], [0.541, 0.033, 0.303])
  }
}

// Green loops flank the Welcome sign. Bake one rounded profile repeatedly
// into the street mesh so a row of thin rails costs no extra draw calls.
function railing(g: Shapes, s: number) {
  const shape = new T.Shape()
  shape.absarc(0, 0.317, 0.12, 0, Math.PI, false)
  shape.absarc(0, -0.317, 0.12, Math.PI, tau, false)
  const inner = new T.Path()
  inner.absarc(0, 0.317, 0.081, Math.PI, 0, true)
  inner.absarc(0, -0.317, 0.081, 0, -Math.PI, true)
  shape.holes.push(inner)
  const rail = new T.ExtrudeGeometry(shape, { depth: 0.046, bevelEnabled: false, curveSegments: 2 })
  g.block(kerb, [at(s + 7, 11.121), 0.181, -s - 7], [7.657, 0.463, 16.383])
  for (let j = 0; j < 72; j++) {
    const row = s - 1 + j * 0.23
    g.solid(rail, 0x25594d, [at(row, 6.888), 0.963, -row], [1, 1, 1], [0, -halfPi, 0])
    if (j % 6 === 2) {
      g.block(post, [at(row, 6.908), 0.915, -row], [0.066, 1.032, 0.073])
      g.block(0x56615f, [at(row, 6.913), 0.527, -row], [0.156, 0.137, 0.168])
    }
  }
  rail.dispose()
  for (let i = 0; i < 8; i++) {
    const row = s - 1.28 + i * 2.16
    const x = at(row, 6.9)
    const dx = at(row + 2.16, 6.9) - x
    g.block(
      0xc1a685,
      [x + dx * 0.5, 0.23, -row - 1.08],
      [0.472, 0.596, Math.hypot(2.155, dx)],
      [0, -Math.atan2(dx, 2.16), 0],
    )
  }
  // Silver stanchions and visitor notice alongside the exposed median.
  for (const j of [1.85, 12.74]) {
    const row = s + j,
      x = at(row, 7.78)
    g.rod(0xb9c1c7, [x, 0, -row], [x, 6.49, -row], 0.129)
    g.disc(0x7f8d99, [x, 0.317, -row], 0.205, 0.47)
    for (const sign of [-1, 1]) {
      g.rod(0xb9c1c7, [x, 5.35, -row], [x, 6.382, sign * 0.394 - row], 0.052)
      g.disc(0x424b55, [x, 6.363, sign * 0.394 - row], 0.19, 0.171)
    }
    if (j < 2) continue
    g.block(0xe1ddce, [x - 0.149, 2.82, -row], [0.071, 0.996, 0.587])
    for (let line = 0; line < 8; line++)
      g.block(
        line ? 0x565558 : 0x783c33,
        [x - 0.192, 3.22 - line * 0.106, -row],
        [0.018, line ? 0.019 : 0.047, line % 3 ? 0.402 : 0.363],
      )
  }
}

function tower(g: Shapes, x: number, s: number, w: number, h: number, c: number, glass: number) {
  g.block(glass, [x, h * 0.5, -s], [w, h, 10])
  const step = h > 15 ? 1.45 : 1.06
  for (let y = 0.19; y < h; y += step) g.block(c, [x, y, -s], [w + 0.115, 0.128, 10.126])
  for (const dx of [-0.5, 0.45]) g.block(c, [x + w * dx, h * 0.5, -s + 5.06], [0.24, h, 0.19])
  g.block(c, [x, h, -s], [w + 0.125, 0.56, 10.24])
  g.block(glass, [x - w * 0.15, h + 0.63, -s], [w * 0.48, 0.747, 4.196])
}

function parking(g: Shapes, x: number, s: number, levels: number) {
  const colour = 0xe1d8ca
  g.block(0x3f3e42, [x, levels * 0.65, -s], [12.04, levels * 1.3, 4.055])
  for (let j = 0; j <= levels; j++) g.block(colour, [x, j * 1.3 + 0.13, -s], [12.73, 0.59, 4.58])
  for (const dx of [-6.21, 0, 6.21])
    for (const dz of [-1.98, 2.27]) g.block(colour, [x + dx, levels * 0.65, dz - s], [0.351, 1.3 * levels + 0.3, 0.386])
  const signX = x - 3.1
  g.block(0x124575, [signX, 2.245, 2.32 - s], [1.231, 1.317, 0.219])
  letters(g, 'P', signX, 2.245, 2.451 - s, 0.792, ivory)
}

function pavement(g: Shapes, start: number, last: number, walks: number[]) {
  const half = roadWidth('vegas')
  const segment = (
    s: number,
    offset: number,
    length: number,
    width: number,
    top: number,
    h: number,
    colour: number,
  ) => {
    const x = at(s, offset)
    const dx = at(s + length, offset) - x
    g.block(
      colour,
      [x + dx * 0.5, top - h * 0.5, -s - length * 0.5],
      [width, h, Math.hypot(length, dx)],
      [0, -Math.atan2(dx, length), 0],
    )
  }
  for (let s = start; s < last; s += 4) {
    for (const side of [-1, 1]) {
      segment(s, side * (half + 0.075), 3.989, 0.178, 0.088, 0.146, kerb)
      segment(s, side * (half + 1.451), 3.979, 2.594, 0.073, 0.124, 0xcfc8bd)
    }
    if ((s - start) % 8 === 0 && walks.every((row) => Math.abs(row - s - 1.1) > 3.3))
      segment(s, -1.355, 2.2, 0.113, 0.014, 0.023, ivory)
  }
  for (const row of walks) {
    for (let i = -4; i <= 4; i++) segment(row - 1.313, i * 0.768, 2.626, 0.435, 0.014, 0.023, ivory)
    for (const side of [-1, 1]) segment(row + side * 1.462 - 0.042, 0, 0.084, half * 2, 0.014, 0.023, ivory)
  }
}

export function stripStreet(root: T.Group, material: T.Material) {
  const g = new Shapes()
  const globe = station[indexOf('sphere')]
  const pyramid = station[indexOf('luxor')]
  const rioSign = station[indexOf('rio')]
  const welcome = station[indexOf('vegas')]
  pavement(g, boulevard, welcome + 24, [globe + 9, pyramid + 13, rioSign + 17, welcome - 11])
  for (let s = boulevard + 17; s < welcome + 18; s += 20) pole(g, s, -1, s % 40 > 20)
  for (const [i, s] of [
    globe - 7,
    globe + 16,
    pyramid - 3,
    pyramid + 18,
    rioSign - 5,
    rioSign + 22,
    welcome - 16,
  ].entries())
    pole(g, s, 1, i < 2 || i > 4)
  // Decks and facades behind the open grass in the Sphere cut.
  parking(g, 21.5, globe + 8, 2)
  tower(g, 42, globe + 17, 15, 19, 0xcedeeb, 0x528497)
  tower(g, 18, globe + 44, 14, 16, 0xd3c6b7, 0x84878a)
  // Dark green bollards with two silver rings from the Luxor pass.
  for (let j = 0; j < 10; j++) {
    const s = pyramid - 2 + j * 1.524
    const x = at(s, 6.71)
    g.disc(post, [x, 0.48, -s], 0.155, 1.112)
    for (const h of [0.729, 0.848]) g.disc(0xe9ede6, [x, h, -s], 0.161, 0.054)
  }
  tower(g, 58, pyramid + 17, 11.5, 22, 0x335263, 0x22364a)
  tower(g, 22, pyramid + 69, 12, 9, 0xdabb83, 0x726357)
  // Rio's hotel has close red bands across a dark glass wall.
  tower(g, 37, rioSign + 17, 18.3, 14, 0xd53544, 0x4c2e46)
  parking(g, 15.4, rioSign + 32, 3)
  railing(g, welcome)
  // Road signs and aerial lines beyond the median in the final cut.
  const sign = at(welcome + 6, 16)
  g.rod(steel, [sign, 0, -welcome - 6], [sign, 4, -welcome - 6], 0.047)
  for (const [i, label] of ['LAS VEGAS BLVD', 'SOUTH'].entries()) {
    const y = 3.815 - i * 0.497
    g.block(0x144279, [sign, y, -welcome - 6], [2.691, 0.447, 0.117])
    letters(g, label, sign, y, -welcome - 5.913, 0.169, ivory)
  }
  for (let j = 0; j < 3; j++) {
    const x = 21 + j * 10
    g.rod(0x736656, [x, 0, -welcome - 5], [x, 10, -welcome - 5], 0.114, 'taper')
    for (let i = 0; i < 3; i++) {
      const y = 9.669 - i * 0.74
      g.block(steel, [x, y, -welcome - 5], [0.21, 0.109, 1.519])
      if (j < 2) g.rod(0x43372c, [x, y + 0.087, -welcome - 4.359], [x + 10, y + 0.087, -welcome - 4.359], 0.018)
    }
  }
  g.mesh('Strip street', root, material).userData.strip = true
}
