import * as T from 'three'
import { group, Shapes, type Point } from '../shapes'
import { equipment } from './gear'

const sides = [-1, 1]
const charcoal = 0x272831
const tub = 0xd45220
const steps = 16
const sample = (i: number) => Math.sin((i / steps - 0.5) * Math.PI)

// Two skins over the same tapered floor. Leave air between the pole clips
// and the fly. The poles spring from the corners of the low orange tub.
function skin(u: number, v: number, outer: boolean): Point {
  const rise = (1 - Math.abs(u) ** 1.76) ** 0.82
  const height = 1.23 - 0.21 * v * v + 0.075 * v - 0.064 * Math.abs(u * u - v * v)
  const width = (outer ? 1.04 : 0.886) * (1 + 0.091 * v)
  return [width * u, (outer ? 0.066 : 0.157) + rise * (height - (outer ? 0 : 0.204)), (outer ? 1.14 : 1.03) * v]
}

function panels(g: Shapes, ed: boolean, outer: boolean) {
  const top = new T.Color(!outer ? 0xe2e0d7 : ed ? 0xb1e651 : 0xf98733)
  const base = new T.Color(!outer ? 0x9396a0 : ed ? 0x66922c : 0xb93c17)
  const tint = new T.Color()
  const stride = steps + 1
  for (let j = 0; j <= steps; j++) {
    const v = sample(j)
    for (let i = 0; i <= steps; i++) {
      const [x, y, z] = skin(sample(i), v, outer)
      const seam = i === j || i + j === steps
      const fold = seam || !i || i === steps || !j || j === steps ? 0 : Math.sin(7 * i + 4 * j) * Math.cos(2.4 * i)
      tint
        .copy(base)
        .lerp(top, y * 0.76)
        .multiplyScalar(seam ? 0.78 : 1 + 0.16 * fold)
      const p = g.point(x, y + fold * 0.022, z, tint)
      if (i && j) g.quad(p - stride - 1, p - 1, p, p - stride)
    }
  }
  const foot = g.point(0, outer ? 0.066 : 0.157, outer ? -1.14 : -1.03, outer ? base : 0x393841)
  for (let i = 1; i <= steps; i++) g.face(foot, i - 1, i)
}

// At the front the two wings of the fly pull out past the floor. The
// flat-topped opening frames a second, recessed mesh door. Ed's is zipped.
function entrance(g: Shapes, ed: boolean, outer: boolean) {
  const fabric = !outer ? 0x62616a : ed ? 0x83bf37 : 0xd95923
  const tape = !outer ? charcoal : ed ? 0x52712b : 0xa83b14
  const net = !outer && ed ? g.point(-0.032, 0.157, 1.063, 0x494a4b) : -1
  let previous: Point | undefined
  let panel = 0
  let meshEdge = 0
  for (let i = 0; i <= steps; i++) {
    const u = sample(i)
    const high = 1 - Math.max(0, (Math.abs(u) - 0.39) / 0.61)
    const door: Point = outer
      ? [u * 0.789 - 0.046, 0.057 + high * 0.91, 1.49 - high * 0.33 + 0.093 * u]
      : [u * 0.629, 0.157 + high * 0.646, 1.026 + 0.013 * Math.cos(11 * u)]
    const start = g.point(...skin(u, 1, outer), fabric)
    const edge = g.point(...door, outer ? (ed ? 0xa6d544 : 0xff7622) : 0x85878c)
    if (previous) {
      g.quad(panel, panel + 1, edge, start)
      g.rod(tape, previous, door, outer ? 0.015 : 0.011)
    }
    if (net >= 0) {
      const p = g.point(...door, i % 2 ? 0x757879 : 0x9a9a9c)
      if (i) g.face(net, p, meshEdge)
      meshEdge = p
    }
    previous = door
    panel = start
  }
  if (net >= 0) {
    g.rod(charcoal, [-0.032, 0.157, 1.073], [0, 0.803, 1.051], 0.013)
    g.block(0xe7b73e, [-0.026, 0.281, 1.081], [0.025, 0.071, 0.021])
  }
  if (!outer) return
  for (const side of sides) {
    const tie: Point = [side * 0.625 - 0.045, 0.361, 1.38 + 0.074 * side]
    g.rod(fabric, [side * 0.854 - 0.046, 0.064, 1.49 + 0.093 * side], tie, 0.036, 'taper')
    g.rod(fabric, [side * 0.309 - 0.046, 0.958, 1.168 + 0.036 * side], tie, 0.027, 'taper')
    g.block(charcoal, tie, [0.092, 0.043, 0.066], [0, 0, 0.4 * side])
    g.rod(0xf4be57, tie, [tie[0] - side * 0.02, 0.245, tie[2] + 0.027], 0.009)
  }
}

function polePoint(u: number, v: number): Point {
  const p = skin(u, v, false)
  p[0] *= 1.036
  p[1] += 0.039
  p[2] *= 1.034
  return p
}

function frame(g: Shapes) {
  const clip = equipment('clip', [charcoal, 0x55535a]).geometry()
  for (const side of sides) {
    let prev: Point | undefined
    for (let i = 0; i <= steps; i++) {
      const u = sample(i)
      const p = polePoint(u, side * u)
      if (prev) g.rod(0xd8d4c9, prev, p, 0.013)
      if (i === 2 || i === 14) {
        const yaw = Math.atan2(p[0], p[2]) - 0.92
        g.solid(clip, 0xffffff, p, [1, 1, 1], [0, yaw, 0])
      }
      if (i % 4 === 1) g.rod(charcoal, skin(u, side * u, false), p, 0.017)
      if (i === 0 || i === steps) g.rod(0xb5b4b3, [p[0], 0.019, p[2]], p, 0.016)
      prev = p
    }
  }
  clip.dispose()
}

function floor(g: Shapes, ed: boolean) {
  const base = ed ? 0x55842a : tub
  const corners = [skin(-1, -1, false), skin(1, -1, false), skin(1, 1, false), skin(-1, 1, false)]
  const start = g.p.length / 3
  for (const [x, , z] of corners) g.point(x, 0.02, z, charcoal)
  g.quad(start, start + 3, start + 2, start + 1)
  for (let i = 0; i < 4; i++) {
    const a = corners[i],
      b = corners[(i + 1) % 4]
    const edge = g.point(...a, base)
    g.point(...b, base)
    g.point(b[0], 0.013, b[2], ed ? charcoal : 0x95331b)
    g.point(a[0], 0.013, a[2], ed ? charcoal : 0x95331b)
    g.quad(edge, edge + 1, edge + 2, edge + 3)
    g.rod(ed ? 0x6fa733 : 0xe36c2c, a, b, 0.009)
  }
}

function bedding(tent: T.Group, material: T.Material) {
  const bed = equipment('bed', [0x393235, 0xe3692d])
  // Grey ribbed pillow and room on the right for the paper roll.
  bed.soft(0x686666, [-0.088, 0.147, -0.772], [0.571, 0.115, 0.324], 0.053)
  for (let i = 0; i < 4; i++) bed.oval(0xa59d99, [-0.088, 0.191, -0.884 + i * 0.074], [0.27, 0.048, 0.063])
  const mesh = bed.mesh('Pad, pillow and sleeping bag', tent, material)
  mesh.position.set(-0.106, 0.023, 0)
  const paper = new Shapes()
  paper.disc(0xfff8e6, [0.476, 0.109, -0.658], 0.087, 0.164)
  paper.disc(0x8d6442, [0.476, 0.192, -0.658], 0.034, 0.004)
  paper.block(0xf4ede4, [0.565, 0.103, -0.612], [0.014, 0.159, 0.133], [0, -0.28, 0.042])
  const roll = paper.mesh('Paper roll', tent, material)
  return { mesh, roll }
}

function rime(tent: T.Group, material: T.Material) {
  const g = new Shapes()
  for (let j = 0; j <= 12; j++) {
    const v = (j - 6) / 6
    for (let i = 0; i <= 10; i++) {
      const u = ((i - 5) / 5) * (0.49 + 0.081 * Math.sin(j * 4.7))
      const [x, y, z] = skin(u, v, true)
      const p = g.point(x, y + 0.028, z, i === 0 || i === 10 ? 0xc28a64 : 0xe8e4d9)
      if (i && j) g.quad(p - 12, p - 1, p, p - 11)
    }
  }
  return g.mesh('Ice on the fly', tent, material)
}

export function shelter(parent: T.Group, cloth: T.Material, ed: boolean) {
  const tent = group(parent, ed ? 'Green tent' : 'Orange tent')
  const inner = new Shapes()
  panels(inner, ed, false)
  entrance(inner, ed, false)
  frame(inner)
  floor(inner, ed)
  const body = inner.mesh('Inner, tub and poles', tent, cloth)
  body.matrixAutoUpdate = false
  const canopy = new Shapes()
  panels(canopy, ed, true)
  entrance(canopy, ed, true)
  // Ed's tent is already up. Bake its fixed lines and pegs with the fly.
  if (ed) {
    for (const [sx, sz] of stakes) {
      // The two tents share a narrow gap. Keep Ed's lines short at the door.
      const x = sz > 0 ? sx * 0.92 : sx
      const z = sz > 0 ? sz * 0.92 : sz
      stake(canopy, x, z)
      canopy.rod(0xe5bd61, [x, 0.102, z], skin(...tiePoint(x, z), true), 0.007)
    }
  }
  const fly = canopy.mesh('Rainfly', tent, cloth)
  const bed = ed ? null : bedding(tent, cloth)
  const ice = ed ? null : rime(tent, cloth)
  return { tent, body, fly, bed, ice }
}

// Clockwise NW, NE, SE, SW as on the controls.
const stakes = [
  [-1.08, -1.44],
  [1.29, -1.56],
  [1.16, 1.92],
  [-1.2, 1.71],
]

function stake(g: Shapes, x: number, z: number) {
  g.rod(0xbcb8ad, [x * 0.983, -0.026, z], [x * 1.008, 0.159, z], 0.013)
  g.rod(0xe75214, [x, 0.114, z], [x * 1.008, 0.159, z], 0.022)
}

const tiePoint = (x: number, z: number) => [Math.sign(x) * sample(13), Math.sign(z) * sample(13)] as const

// The player's peg is stationary in the tent frame and a separate,
// unit-length cord follows the pole or fly.
export function guyLines(parent: T.Group, material: T.Material) {
  const axis = new T.Vector3(0, 1, 0)
  const tie = new T.Vector3()
  return stakes.map(([x, z]) => {
    const g = new Shapes()
    const hook = new T.Vector3(x, 0.102, z)
    stake(g, x, z)
    const peg = g.mesh('Stake', parent, material)
    const line = new Shapes()
    line.rod(0xfba740, [0, -0.5, 0], [0, 0.5, 0], 0.007)
    const cord = line.mesh('Guy line', parent, material)
    const [u, v] = tiePoint(x, z)
    const pole = new T.Vector3(...polePoint(u, v))
    const fly = new T.Vector3(...skin(u, v, true))
    return (visible: boolean, body?: T.Matrix4) => {
      peg.visible = cord.visible = visible
      if (!visible) return
      if (body) tie.copy(pole).applyMatrix4(body)
      else tie.copy(fly)
      cord.position.lerpVectors(hook, tie, 0.5)
      cord.scale.y = hook.distanceTo(tie)
      cord.quaternion.setFromUnitVectors(axis, tie.sub(hook).normalize())
    }
  })
}
