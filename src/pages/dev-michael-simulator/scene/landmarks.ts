import { collectible } from './collectibles'
import { supplies } from '../core/jobs'
import * as T from 'three'
import { seededRandom } from '@/lib/seededRandom'
import type { DrylandBank } from '@/lib/trees/dryland'
import { natural, type Habitat } from '../core/habitat'
import { center, course, ground, roadWidth, serviceApron } from '../core/trail'
import { station } from '../core/route'
import { stops, type Stop, type Feature } from '../core/trip'
import { group, halfPi, Shapes, tau, type Point } from './shapes'
import type { Stage } from './land'
import { board, town, trailer } from './buildings'
import { pacificGasoline, workshopYard } from './station'
import { strip, stripStreet } from './strip'
import { landmarkNature } from './landmarkNature'

const ivory = 0xffedcb,
  wood = 0x68402c,
  dark = 0x353032,
  steel = 0x645f57,
  red = 0xb33122,
  goldPaint = 0xffc246

function windmill(g: Shapes, x: number, z: number) {
  const hub = 7.26
  const p: Point = [x, hub, z]
  for (const side of [-1, 1])
    for (const dz of [-1, 1]) {
      g.rod(steel, [x + side * 1.36, -0.85, z + dz * 1.36], p, 0.051)
      for (let i = 0; i < 3; i++)
        g.rod(
          steel,
          [x + side * (1.26 - i * 0.35), i * 2, z + dz * 0.88],
          [x - side * (0.96 - i * 0.33), i * 2 + 2, z + dz * 0.66],
          0.029,
        )
    }
  g.disc(dark, p, 0.25, 0.77, [halfPi, 0, 0])
  for (let i = 0; i < 14; i++) {
    const a = (tau * i) / 14
    g.block(0x957e65, [x + Math.cos(a) * 1.23, hub + Math.sin(a) * 1.23, z + 0.44], [1.37, 0.34, 0.079], [0, 0.32, a])
  }
  g.ring(dark, [x, hub, z + 0.43], 1.54, 0.037)
}

const cowFacing = 87.4
function cow(g: Shapes) {
  const white = 0xf6ead7
  const ink = 0x29292c
  g.oval(white, [0, 1.24, 0], [1.42, 0.683, 0.596])
  g.oval(ink, [-0.43, 1.3, 0.055], [0.57, 0.645, 0.61])
  g.oval(ink, [0.714, 1.31, 0.053], [0.537, 0.55, 0.548])
  for (const x of [-0.85, 0.87])
    for (const side of [-0.32, 0.32]) {
      g.rod(white, [x, 1.18, side], [x, 0.084, side], 0.182, 'taper')
      g.disc(ink, [x, 0.064, side], 0.12, 0.149)
    }
  g.oval(white, [1.31, 1.69, 0.23], [0.429, 0.476, 0.47])
  for (const dz of [-0.23, 0.23]) {
    g.oval(ink, [1.56, 1.79, 0.23 + dz], [0.12, 0.112, 0.126])
    g.rod(ivory, [1.34, 1.936, 0.23 + dz], [1.486, 2.279, 0.23 + dz * 2.183], 0.093, 'twig')
    g.oval(ink, [1.309, 1.83, 0.23 + dz * 2.124], [0.178, 0.088, 0.227])
  }
  // A white blaze between black cheeks, down to a pale muzzle.
  for (const dz of [-0.17, 0.17]) g.oval(ink, [1.35, 1.7, 0.23 + dz], [0.4, 0.44, 0.33])
  g.oval(white, [1.4, 1.72, 0.23], [0.4, 0.43, 0.2])
  g.oval(0xe6cfc0, [1.62, 1.459, 0.23], [0.35, 0.235, 0.31])
  g.rod(ink, [-1.19, 1.39, 0], [-1.483, 0.687, -0.093], 0.041)
  windmill(g, -5, -6)
}

// Raised ore chute with a cross-braced trestle, hopper and pulley at 17:12.
function works(g: Shapes, id: string) {
  const iron = 0x45342c,
    rust = 0x94472d
  if (id === 'gem') {
    board(g, 'GEMFIELD', 'NEVADA', 0, 2.25, 0, 3.63, wood)
    return
  }
  for (let j = 0; j < 5; j++) {
    const x = -5.74 + j * 2.59,
      h = 1.7 + j * 0.895
    for (const side of [-1, 1]) {
      g.block(iron, [x, h * 0.5 - 1, side * 0.71], [0.131, h + 2, 0.129])
      if (j > 0) g.rod(steel, [x - 2.59, -0.38, side * 0.71], [x, h, side * 0.71], 0.054)
      g.rod(iron, [x, -0.31, side * 0.71], [x, h, -side * 0.71], 0.055)
    }
    g.block(rust, [x, h - 0.153, 0], [0.269, 0.2, 1.92])
  }
  const angle = Math.atan(0.895 / 2.59)
  g.block(0x714025, [0, 3.692, 0], [13.35, 0.453, 1.668], [0, 0, angle])
  g.block(iron, [0, 3.966, 0], [13.35, 0.055, 1.446], [0, 0, angle])
  for (const side of [-1, 1]) {
    g.block(rust, [0, 4.027, side * 0.835], [13.35, 0.565, 0.13], [0, 0, angle])
    for (let j = 0; j < 15; j++) {
      const x = -6.081 + j * 0.869
      g.block(0x54392e, [x, 3.898 + (x * 0.895) / 2.59, side * 0.911], [0.087, 0.919, 0.081], [0, 0, angle])
    }
  }
  g.block(iron, [-4.726, 2.602, 0], [2.75, 0.98, 2.74])
  g.block(rust, [-4.726, 3.44, 0], [3.575, 0.99, 3.149])
  for (const dx of [-1.33, 1.33]) g.block(iron, [-4.726 + dx, 1.217, 1.472], [0.186, 5.532, 0.19])
  if (id === 'ludwig') return
  for (const side of [-1, 1]) {
    g.block(rust, [4.693, 6.09, side * 1.219], [0.23, 3.631, 0.241])
    g.rod(iron, [2.481, 4.66, side * 1.216], [4.69, 7.78, side * 1.216], 0.076)
    g.rod(steel, [4.693, 7.779, side * 1.219], [-3.301, 4.026, side * 1.219], 0.035)
  }
  g.block(iron, [4.693, 7.764, 0], [0.247, 0.237, 2.86])
  g.ring(steel, [4.713, 6.118, 1.489], 1.027, 0.128)
  g.disc(iron, [4.713, 6.118, 1.492], 0.246, 0.361, [halfPi, 0, 0])
  for (let j = 0; j < 4; j++) g.block(steel, [4.713, 6.118, 1.474], [2.05, 0.107, 0.152], [0, 0, (j * tau) / 8])
  for (let j = 0; j < 13; j++) g.block(steel, [0.061, 0.217 + j * 0.319, 1.141], [0.793, 0.067, 0.11])
  for (const x of [-0.399, 0.521]) g.block(iron, [x, 1.516, 1.141], [0.082, 6.23, 0.092])
}

function pool(g: Shapes, small: boolean) {
  const radius = small ? 1.1 : 2.3,
    depth = small ? 1.4 : 1.92
  g.oval(0x4f989c, [0, 0.027, 0], [radius, 0.271, depth])
  for (let j = 0; j < 16; j++) {
    const x = Math.sin(j * 1.47) * radius * 0.64,
      z = Math.cos(j * 2.61) * depth * 0.521
    const y = 0.038 + 0.271 * Math.sqrt(1 - (x / radius) ** 2 - (z / depth) ** 2)
    g.block(j % 2 ? 0x63c3ba : 0x84c9c4, [x, y, z], [radius * 0.166, 0.014, 0.026], [0, 0.53, 0])
  }
  if (small) {
    for (const x of [-0.18, 0.139]) {
      g.disc(0xa8d7e7, [x, 0.67, 1.383], 0.124, 0.466)
      g.disc(0x1a65b5, [x, 0.646, 1.383], 0.13, 0.122)
      g.disc(0x124488, [x, 0.934, 1.383], 0.071, 0.06)
    }
  } else {
    g.block(0xd4c3a3, [0.295, 0.386, 1.977], [1.921, 0.131, 0.949])
    g.block(0x236592, [0.833, 0.657, 2], [0.639, 0.422, 0.466])
    g.block(ivory, [0.833, 0.898, 2], [0.68, 0.113, 0.492])
  }
}

function skyline(g: Shapes, vegas: boolean) {
  const rng = seededRandom(103)
  const wall = new T.PlaneGeometry()
  for (let i = 0; i < 28; i++) {
    const x = rng() * 198 - 99,
      z = rng() * 43 - 56,
      h = 4 + rng() * 24
    const w = 5.86 + (i % 4) * 1.869
    const paint = [0x905f6f, 0xc79055, 0x29687a, 0xbfc3bb, 0xbd8172][i % 5]
    const glass = [0x3b4957, 0x645352, 0x264359, 0x3c6076][i % 4]
    g.block(paint, [x, h * 0.5 - 2, z], [w, h + 4, 8])
    for (let j = 1; j < h - 0.41; j += 1.29) {
      g.solid(wall, glass, [x, j, z + 4.077], [w - 0.57, 0.831, 1])
      if (i % 3)
        g.solid(
          wall,
          0x4e4546,
          [x - Math.sign(x) * (w * 0.5 + 0.071), j, z],
          [7.712, 0.833, 1],
          [0, -Math.sign(x) * halfPi, 0],
        )
    }
    for (const dx of [-0.308, 0, 0.308]) g.block(paint, [x + dx * w, h * 0.5 - 1, z + 4.154], [0.241, h + 2, 0.211])
    if (i % 3) g.block(paint, [x, h + 0.661, z], [w * 0.724, 1.539, 4.324])
  }
  wall.dispose()
  if (vegas) {
    g.rod(0xd6bfa7, [-7, 0, 2], [-7, 38, 2], 1.5, 'taper')
    g.disc(0xf0d8be, [-7, 34, 2], 2.59, 1.22)
    g.disc(0x394857, [-7, 34.8, 2], 2.29, 0.59)
    g.rod(red, [-7, 38, 2], [-7, 44, 2], 0.26)
  }
}

// The wall on Michael's right at 37:24 follows the bend in the shoulder.
// A straight barrier facing the chase camera would run across the road.
function highway(g: Shapes, land: Stage['land'], s: number, offset: number) {
  const x0 = center(land, s) + offset
  const y0 = ground(land, x0, s)
  const sample = (d: number, row: number): Point => {
    const x = center(land, row) + d
    return [x - x0, ground(land, x, row) - y0, s - row]
  }
  const segment = (tint: number, d: number, row: number, w: number, h: number, lift: number, len: number) => {
    const a = sample(d, row)
    const b = sample(d, row + len)
    const length = Math.hypot(b[0] - a[0], len)
    g.block(
      tint,
      [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5 + lift, (a[2] + b[2]) * 0.5],
      [w, h, length + 0.014],
      [Math.atan2(b[1] - a[1], length), -Math.atan2(b[0] - a[0], len), 0],
    )
  }
  for (let j = 0; j < 30; j++) {
    const row = s - 45 + j * 3
    segment(0x90644b, 4.373, row, 0.43, 1.22, 0.436, 3)
    segment(0xca9977, 4.373, row, 0.462, 0.124, 1.088, 3)
    segment(ivory, 2.22, row, 0.123, 0.024, 0.058, 3)
    segment(goldPaint, -3.04, row, 0.137, 0.024, 0.058, 3)
    if (j % 3 === 0) {
      segment(ivory, -0.914, row, 0.104, 0.024, 0.058, 2.29)
      const [x, y, z] = sample(4.37, row)
      g.block(0xffba3d, [x - 0.22, y + 0.809, z], [0.082, 0.19, 0.143])
    }
  }
  const [x, y, z] = sample(6.493, s + 3.6)
  board(g, 'LAS VEGAS', '↑', x, y + 3.061, z, 4.154)
}

function cemetery(g: Shapes) {
  for (let i = 0; i < 22; i++) {
    const x = (i % 6) * 1.5 - 4,
      z = -Math.floor(i / 6) * 2.26
    g.block(0xa78b70, [x, 0.019, z - 0.503], [0.775, 0.274, 1.41])
    if (i % 3 === 1) {
      g.block(0xc6b9aa, [x, 0.341, z], [0.489, 0.988, 0.192])
      g.block(0x776759, [x, 0.565, z + 0.1], [0.309, 0.165, 0.029])
    } else {
      g.block(wood, [x, 0.411, z], [0.086, 1.513, 0.08])
      g.block(wood, [x, 0.824, z], [0.597, 0.077, 0.086])
    }
  }
  for (const side of [-1, 1]) {
    g.block(steel, [side * 3.364 + 0.113, 0.556, 1.34], [4.14, 0.072, 0.067])
    for (let i = 0; i < 12; i++) g.block(dark, [side * (1.44 + i * 0.35) + 0.113, 0.373, 1.34], [0.033, 1.11, 0.036])
  }
  board(g, 'OLD TONOPAH', 'CEMETERY', 0.113, 2.21, 1.29, 3.577, wood)
}

function feature(g: Shapes, style: Exclude<Feature, 'bridge'>, stop: Stop) {
  switch (style) {
    case 'trailer':
      trailer(g)
      workshopYard(g)
      break
    case 'cow':
      cow(g)
      break
    case 'mine':
      works(g, stop.id)
      break
    case 'creek':
    case 'spring':
    case 'pool':
      pool(g, style !== 'pool')
      break
    case 'strip':
    case 'sign':
      strip(g, stop.id)
      break
    case 'city':
      if (stop.id === 'overlook' || stop.id === 'reno') skyline(g, stop.id === 'overlook')
      else if (serviceApron(stop)) pacificGasoline(g)
      else town(g, stop)
      break
    case 'pass':
      board(g, stop.id === 'crest' ? 'PINE NUT' : 'POTOSI', 'PASS  ↑', 0, 1.98, 0, 3.24, 0x664225)
      break
    case 'tower':
      windmill(g, 0, -2)
      board(g, 'LUNING', 'NEVADA', 0.21, 1.964, 1.772, 3.204)
      break
    case 'cemetery':
      cemetery(g)
      break
    case 'dune':
      for (let i = 0; i < 11; i++) g.oval(0xe4b471, [i * 4, -1, -39 - i * 3], [18, 5 + i * 0.88, 17], [0, 0.65, 0.22])
      board(g, 'BIG DUNE', 'RECREATION AREA', 0, 1.98, 0, 4.1, wood)
      break
    default:
      town(g, stop)
  }
}

// Put each model beside the track. Look along the same vector when the
// rider stops so that even a narrow view has the subject in frame.
export function sightline(stop: Stop) {
  const service = serviceApron(stop)
  if (service) return service
  switch (stop.id) {
    case 'reno':
      return [65, -118]
    case 'overlook':
      return [462, 18]
    case 'sphere':
      return [22, 21]
    case 'luxor':
      return [34, 31]
    case 'rio':
      return [11, 10]
    case 'vegas':
      return [8.8, 8.76]
  }
  switch (stop.feature) {
    case 'diner':
      return [17, 17]
    case 'mine':
      return [8, -10]
    case 'tower':
      return [9.7, 8.1]
    case 'dune':
      return [8, 6.6]
    case 'pool':
      return [6, -5.1]
    case 'spring':
      return [5, 5.1]
    case 'bridge':
      return [25, 5.4]
    case 'city':
    case 'ghost':
    case 'thrift':
    case 'market':
    case 'workshop':
    case 'motel':
    case 'clown':
      return [12, 12]
    default:
      return [7, 5.1]
  }
}

export function landmarks(root: T.Group, stage: Stage, bank: DrylandBank | null, habitat: Habitat = natural) {
  const { land, first, last } = stage
  const nature = landmarkNature(root, land, bank, habitat)
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.83 })
  const put = (s: number, offset: number, angle: number, shape: Shapes, name: string) => {
    const x = center(land, s) + offset
    const mesh = shape.mesh(name, root, material)
    mesh.position.set(x, ground(land, x, s) - 0.057, -s)
    mesh.rotation.y = angle
    return mesh
  }
  for (let i = first; i <= last; i++) {
    const stop = stops[i]
    const style = stop.feature
    if (stop.id === 'winch') nature.anchor(station[i], material)
    if (!style) continue
    const g = new Shapes()
    const far = stop.id === 'overlook' || stop.id === 'reno'
    const [ahead, offset] = sightline(stop)
    const s = station[i] + ahead
    if (style === 'bridge') {
      highway(g, land, s, offset)
      put(s, offset, 0, g, style)
      continue
    }
    feature(g, style, stop)
    const water = style === 'spring' || style === 'creek' || style === 'pool'
    if (water) nature.shore(g, style !== 'pool')
    const side = Math.sign(offset)
    // The matched frame at 26:30 looks her in the face, along 267 degrees.
    const angle = far ? 0 : style === 'cow' ? T.MathUtils.degToRad(90 - (cowFacing - stage.bearing)) : -side * 0.744
    const local = center(land, s)
    let gap =
      style === 'trailer' || far
        ? Math.abs(offset)
        : Math.max(Math.abs(offset) * 0.88, side * (center(land, station[i]) + offset - local))
    if (!far) {
      // A facade can clear the road while a corner or parking spot cuts
      // across a bend. Check in world space before placing the whole set.
      const ca = Math.cos(angle),
        sa = Math.sin(angle),
        margin = roadWidth(land) + 0.43
      for (let j = 0; j < g.p.length; j += 3) {
        const x = g.p[j],
          z = g.p[j + 2]
        const row = s + sa * x - ca * z
        gap = Math.max(gap, margin + side * (center(land, row) - local - ca * x - sa * z))
      }
    }
    const mesh = put(s, side * gap, angle, g, style)
    if (stop.id === 'vegas') mesh.position.y += 0.28
    if (water) nature.grass(mesh, style !== 'pool')
    if (stop.id === 'gem') nature.gemfield(mesh, material)
    if (far) mesh.position.y = ground(land, mesh.position.x, s) - 1
    if (stop.id === 'reno') mesh.name = 'Reno skyline'
  }
  if (land === 'vegas') stripStreet(root, material)
  if (stage.chapter === 0) {
    const g = new Shapes()
    board(g, 'LAS VEGAS', '700 MI  ↑', 0, 2.581, 0, 3.7)
    put(13.6, -4.693, 0.44, g, 'Departure marker')
  }
  const { obstacles, pickups } = course[stage.chapter]
  const objects = new Shapes()
  let log = 0
  for (const [i, { s, x: dx, size, kind }] of obstacles.entries()) {
    const x = center(land, s) + dx,
      y = ground(land, x, s)
    if (kind === 'log') nature.log(objects, log++, x, s, size)
    else if (kind === 'rock') nature.boulder(objects, 'granite', i, x, y, s, size)
    else
      objects.oval(
        kind === 'puddle' ? 0x6e706d : 0x876047,
        [x, y - 0.033, -s],
        [size, 0.103, size * 2.4],
        [0, 0.163, 0],
      )
  }
  if (obstacles.length) objects.mesh('Obstacles', root, material)
  const light = new T.MeshBasicMaterial({ vertexColors: true })
  return pickups.map((p) => {
    const x = center(land, p.s) + p.x
    const item = group(root, 'Trail part', [x, ground(land, x, p.s), -p.s])
    collectible(p.item).mesh(supplies[p.item], item, material)
    const beacon = new Shapes()
    beacon.ring(0xffbf38, [0, 0.04, 0], 0.73, 0.026, [halfPi, 0, 0])
    beacon.block(0xffdc80, [0, 1.51, 0], [0.342, 0.342, 0.056], [0, 0, 0.7854])
    beacon.block(0x402413, [0, 1.51, 0.033], [0.167, 0.167, 0.028], [0, 0, 0.7854])
    beacon.mesh('Beacon', item, light)
    return { p, item }
  })
}
