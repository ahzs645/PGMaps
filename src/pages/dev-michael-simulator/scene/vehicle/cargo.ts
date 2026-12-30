import { fromBase64 } from '@/lib/bytes'
import { seededRandom } from '@/lib/seededRandom'
import { indexOf } from '../../core/trip'
import { letters } from '../buildings'
import { equipment } from '../camp/gear'
import { waterJug } from '../camp/supplies'
import { halfPi, Shapes, tau, type Point } from '../shapes'
import type { Mower } from '../vehicle'
import { jerrycan } from './can.generated'

const black = 0x18191c,
  trim = 0x424147,
  silver = 0xb9b7ab,
  orange = 0xff6819
const axle: Point = [0, 0, halfPi]
const both = [-1, 1]
export const bracket: Point = [0, 0.549, 0.898]

// A single CC0 model serves three mounts. Keep the two rack cans facing
// aft and turn the flatter spare across the footwell, cap to the right.
const can = new DataView(fromBase64(jerrycan).buffer)
function fuelCan(g: Shapes, x: number, spare = false) {
  const first = g.p.length / 3
  const count = can.getUint8(0)
  const cap = can.getUint8(1)
  const unit = (offset: number) => can.getInt16(offset, true) / 1000
  let at = 2
  for (let i = 0; i < count; i++, at += 6) {
    const dx = unit(at),
      dy = unit(at + 2),
      dz = unit(at + 4)
    if (spare) g.point(dz * 0.492, 0.441 + dy * 0.301, 0.068 - dx * 0.151, i < cap ? 0xb62320 : 0xeebe26)
    else g.point(x + dx * 0.232, 0.685 + dy * 0.43, 0.958 + dz * 0.358, i < cap ? 0xd12b20 : black)
  }
  for (; at < can.byteLength; at++) g.i.push(first + can.getUint8(at))
}

const joint = (s: number): Point => [s * 0.218, 0.42, 0.803]

export function fixedCargo() {
  const g = new Shapes()
  // The spare red can and yellow spout sit between Michael's boots.
  const fuel = new Shapes()
  fuelCan(fuel, 0, true)
  const spare = fuel.geometry()
  g.solid(spare, 0xffffff, [0, 0, 0], [1, 1, 1])
  spare.dispose()
  g.disc(0xf1c32a, [0.157, 0.731, 0.068], 0.035, 0.036)
  g.rod(0xf1c125, [0.157, 0.739, 0.068], [0.194, 0.758, 0.037], 0.02)
  g.rod(0xffe2a1, [0.194, 0.758, 0.037], [0.255, 0.75, -0.014], 0.016)
  g.block(0x292328, [0.122, 0.566, 0.144], [0.026, 0.232, 0.011])
  g.block(0xd8c6a1, [0.057, 0.57, 0.145], [0.08, 0.05, 0.007])
  // A small pale bottle rides on the handle, cap towards the seat (33:12).
  const bottle = waterJug(false).geometry()
  g.solid(bottle, 0xffffff, [0, 0.772, 0.023], [0.41, 0.47, 0.41], [0.824, 0, 0])
  bottle.dispose()
  for (const s of both) {
    g.rod(trim, [s * 0.068, 0.704, 0.068], [s * 0.056, 0.845, 0.069], 0.006)
    g.rod(trim, [s * 0.056, 0.845, 0.069], [0, 0.867, 0.061], 0.006)
  }
  // The little strapped tool roll stays under the seat when the rack goes.
  g.soft(0x332e2a, [0, 0.692, 0.723], [0.418, 0.203, 0.251], 0.069)
  for (const s of both) {
    g.block(0xd56529, [s * 0.128, 0.691, 0.847], [0.024, 0.162, 0.012])
    g.block(0xc36836, [s * 0.128, 0.791, 0.744], [0.024, 0.013, 0.15])
    g.block(silver, [s * 0.128, 0.681, 0.856], [0.039, 0.031, 0.011])
    g.rod(black, [s * 0.186, 0.387, 0.622], [s * 0.138, 0.631, 0.756], 0.021)
  }
  return g
}

export function rackSupports(g: Shapes) {
  // The lower tubes stay on the tractor. When the rack pitches around
  // the surviving centre bracket, the two outer joints pull apart.
  g.rod(black, [0, 0.327, 0.635], bracket, 0.021)
  g.rod(trim, [-0.09, bracket[1], bracket[2]], [0.09, bracket[1], bracket[2]], 0.026)
  for (const s of both) {
    g.rod(black, [s * 0.187, 0.342, 0.613], joint(s), 0.024)
    g.rod(silver, [s * 0.216, 0.414, 0.79], joint(s), 0.025)
    g.rod(black, [s * 0.217, 0.417, 0.797], [s * 0.218, 0.421, 0.805], 0.016)
  }
}

// A stuffed roll rests on the rails and sags over the back. Two narrow
// belts depress the fabric, with a dark folded end beside the rope.
function roll(g: Shapes, sack = false) {
  const n = 16
  const start = g.p.length / 3
  const cloth = [
    0x933214, 0xdf4b15, 0xff7620, 0xad3616, 0xc1411b, 0xfe7d26, 0xff6e18, 0xef5914, 0xba3a11, 0xdd5018, 0xf0651e,
  ]
  for (const [row, [z, y, w, h, tint]] of [
    [0.666, 0.874, 0.128, 0.108, 0xc48921],
    [0.734, 0.944, 0.229, 0.174, 0xf5bd2e],
    [0.856, 0.99, 0.247, 0.19, 0xfdd34c],
    [0.892, 0.99, 0.229, 0.162, black],
    [0.92, 0.984, 0.228, 0.164, black],
    [0.951, 0.979, 0.25, 0.186, 0xeeb72e],
    [1.043, 0.956, 0.256, 0.2, 0xfbd146],
    [1.148, 0.927, 0.223, 0.212, 0xffcb3a],
    [1.197, 0.88, 0.208, 0.211, 0xd19b23],
    [1.224, 0.865, 0.188, 0.212, 0x262427],
    [1.246, 0.849, 0.147, 0.165, 0x353336],
  ].entries()) {
    const base = g.p.length / 3
    for (let i = 0; i < n; i++) {
      const a = (tau * i) / n
      const ripple = 1 + 0.041 * Math.sin(5 * a + 0.4 * row)
      const k = g.point(
        w * Math.cos(a) * ripple + 0.019 * Math.sin(z * 7),
        y + h * Math.sin(a) * ripple,
        z,
        sack ? cloth[row] : tint,
      )
      const j = base + ((i + 1) % n)
      if (row) g.quad(k - n, j - n, j, k)
    }
  }
  const end = g.p.length / 3 - n
  for (let i = 1; i < n - 1; i++) g.face(end, end + i, end + i + 1)
  if (sack) {
    for (let i = 1; i < n - 1; i++) g.face(start, start + i + 1, start + i)
    return
  }
  for (const s of both) {
    g.rod(black, [s * 0.144, 1.072, 1.133], [s * 0.117, 0.944, 1.248], 0.015)
    g.rod(black, [s * 0.117, 0.944, 1.248], [s * 0.098, 0.741, 1.241], 0.015)
    g.rod(black, [s * 0.098, 0.741, 1.241], [s * 0.091, 0.678, 1.148], 0.015)
    g.rod(0x656367, [s * 0.125, 0.905, 1.253], [s * 0.12, 0.846, 1.252], 0.02)
  }
  g.block(0xc0b9a3, [0, 0.8, 1.25], [0.184, 0.018, 0.011])
}

// The camp pack rests on the tool roll once the collector is left behind
// (33:24). The small orange sack hanging aft is clearest at 34:57.
export function remainingKit({ root, bin, provisions }: Pick<Mower, 'root' | 'bin' | 'provisions'>) {
  const strip = indexOf('sphere')
  const pack = new Shapes()
  const bag = equipment('pack', [0x212127, trim, silver, black]).geometry()
  pack.solid(bag, 0xffffff, [0.014, 0.767, 0.864], [0.78, 0.92, 0.83], [halfPi, 0, halfPi])
  bag.dispose()
  for (const s of both) {
    const x = s * 0.128
    pack.rod(black, [x, 0.681, 0.856], [x, 0.836, 1.028], 0.011)
    pack.rod(black, [x, 0.836, 1.028], [x, 0.971, 1.024], 0.011)
    pack.rod(0xba4933, [x, 0.971, 1.024], [x, 1.01, 0.953], 0.006)
    pack.rod(0xba4933, [x, 1.01, 0.953], [x, 1.009, 0.723], 0.006)
    pack.rod(black, [x, 1.009, 0.723], [x, 0.79, 0.666], 0.011)
  }
  const luggage = pack.mesh('Lashed trail pack', root, bin.material)
  const cloth = new Shapes()
  roll(cloth, true)
  const sack = cloth.mesh('Orange stuff sack', root, bin.material)
  sack.geometry.translate(0, -0.874, -0.666)
  sack.position.set(0.138, 0.974, 0.992)
  sack.scale.set(0.38, 0.38, 0.59)
  sack.rotation.set(1.17, 0.054, 0.08)
  luggage.visible = sack.visible = false

  function update(index: number, replay: number | null, visibleRack: boolean, inCamp: boolean) {
    // The Strip montage and garage have bare fenders. A player who kept
    // the rack after the repair still has the complete load.
    if (provisions) provisions.visible = visibleRack || index < strip
    luggage.visible = !visibleRack && !inCamp && index < strip
    sack.visible = luggage.visible && (replay === null || replay >= 2097)
  }
  return { update, luggage, sack }
}

function deereRack(g: Shapes) {
  roll(g)
  for (const s of both) {
    const x = s * 0.362
    fuelCan(g, x)
    g.block(trim, [x, 0.734, 1.138], [0.212, 0.038, 0.013])
    g.rod(silver, [s * 0.506, 0.892, 0.598], [s * 0.506, 0.892, 1.217], 0.02)
    g.rod(trim, [s * 0.506, 0.892, 0.613], [s * 0.448, 0.674, 0.662], 0.018)
    for (const z of [0.833, 1.02]) {
      g.block(0xbb4e26, [s * 0.485, 0.872, z], [0.019, 0.417, 0.021], [0.042, 0, 0.139 * s])
      g.rod(0xdf632f, [s * 0.458, 1.069, z + 0.007], [s * 0.257, 1.072, z + 0.007], 0.011)
    }
    g.rod(black, [s * 0.187, 0.352, 0.625], [x, 0.691, 1.094], 0.023)
  }
  g.block(black, [0, 0.658, 0.999], [0.93, 0.053, 0.348])
  g.rod(silver, [-0.506, 0.892, 1.217], [0.506, 0.892, 1.217], 0.02)
  // The coil hangs off the left end of the rail.
  for (let i = 0; i < 4; i++)
    g.ring(
      i % 2 ? 0x975537 : 0xbc7048,
      [-0.395 + 0.034 * i, 0.727 - 0.014 * i, 1.227 + 0.011 * i],
      0.1,
      0.01,
      [0.096, 0.26 * i, 0.13 - i * 0.084],
      [0.894, 1.79, 1],
    )
  g.rod(0xa6663a, [-0.414, 0.923, 1.216], [-0.278, 0.814, 1.298], 0.014)
}

function pannier(g: Shapes, sign: number) {
  // Two soft collector bags with reinforced hems. The stained fabric hangs
  // lower on the loaded side, pulling the bottom seam away from the centre.
  const n = 24
  const rng = seededRandom(sign * 136)
  const x = sign * 0.231
  const bottom = g.p.length / 3
  for (const [row, [y, span]] of [
    [0.156, 0.77],
    [0.177, 0.845],
    [0.2, 0.831],
    [0.252, 0.833],
    [0.339, 0.844],
    [0.451, 0.856],
    [0.579, 0.908],
    [0.678, 0.948],
    [0.742, 0.99],
    [0.769, 1],
  ].entries()) {
    const base = g.p.length / 3
    for (let i = 0; i < n; i++) {
      const a = (tau * i) / n
      const w = span * (1 + 0.055 * Math.sin(a * 6 + 0.19 * row) + 0.023 * Math.cos(7 * a + row))
      const direction = (value: number) => Math.sign(value) * Math.abs(value) ** 0.495
      const slack = 1 - row / 9
      const dx = direction(Math.cos(a)) * 0.227 * w + slack * sign * 0.024
      const dz = direction(Math.sin(a)) * 0.253 * w
      const hem = 0.022 * Math.sin(3 * a + sign) + 0.017 * Math.cos(a) - sign * 0.019
      // Brown mud dries in patches on the grey canvas, heaviest at the foot.
      const mud = Math.sin(a * 2.3 + sign) * Math.cos(y * 13 + a) + 0.55 * rng() - y * 0.55
      const shade =
        row < 2 ? 0x81674c : mud > 0.42 ? 0x7d6146 : mud > 0.12 ? 0xa18a6c : i % 5 === 1 ? 0xb3a68f : 0xc9bda6
      const k = g.point(x + dx, y + (hem + 0.009 * Math.sin(i * 4 + row)) * slack, 1.135 + dz, shade)
      if (row) {
        const j = base + ((i + 1) % n)
        g.quad(k - n, k, j, j - n)
      }
    }
  }
  const hub = g.point(x, 0.16 - sign * 0.019, 1.135, 0x937958)
  for (let i = 0; i < n; i++) g.face(hub, bottom + i, bottom + ((i + 1) % n))
}

function collector(g: Shapes) {
  g.rod(black, bracket, [0, 0.769, 0.872], 0.023)
  g.rod(trim, [-0.463, 0.76, 0.855], [0.463, 0.76, 0.855], 0.026)
  for (const s of both) {
    g.rod(black, joint(s), [s * 0.339, 0.769, 0.856], 0.023)
    g.rod(silver, joint(s), [s * 0.222, 0.433, 0.805], 0.024)
    pannier(g, s)
  }
  g.soft(0x27282b, [0, 0.936, 1.132], [0.987, 0.367, 0.595], 0.132)
  g.soft(0x393a3d, [0, 0.781, 1.133], [1.008, 0.076, 0.617], 0.029)
  for (const s of both) {
    // Short ribs and the two steel clasps secure the domed cover.
    for (let j = 0; j < 3; j++) {
      const x = s * (0.319 + 0.036 * j)
      g.block(0x3b3a3f, [x, 1.119, 1.097], [0.019, 0.015, 0.23])
    }
    g.block(0x202123, [s * 0.323, 0.777, 1.444], [0.036, 0.092, 0.034])
    g.block(0x626570, [s * 0.323, 0.766, 1.462], [0.024, 0.018, 0.006])
  }
  letters(g, 'HONDA', 0, 0.998, 1.431, 0.079, 0x45454a)
  g.block(0xe7dbbf, [0, 0.883, 1.432], [0.203, 0.095, 0.008])
  g.block(orange, [0, 0.914, 1.437], [0.202, 0.02, 0.007])
  g.block(0x57504c, [0, 0.874, 1.436], [0.163, 0.011, 0.01])
  g.disc(black, [0.495, 0.944, 1.139], 0.151, 0.026, axle)
  g.disc(0xbeb7a5, [0.511, 0.944, 1.139], 0.124, 0.01, axle)
  g.ring(0x7d796a, [0.517, 0.944, 1.139], 0.121, 0.007, [0, halfPi, 0])
  g.block(orange, [0, 0.935, 1.445], [0.038, 0.232, 0.018])
  g.rod(orange, [0, 1.048, 1.444], [0, 1.126, 1.313], 0.019)
  g.block(orange, [0, 1.123, 1.121], [0.04, 0.014, 0.391])
  g.block(orange, [0, 0.651, 1.36], [0.038, 0.373, 0.019], [0.429, 0, 0])
  g.block(0x332626, [0, 0.766, 1.439], [0.097, 0.231, 0.046], [0.1, 0, 0])
  g.block(silver, [0, 0.824, 1.465], [0.078, 0.068, 0.026])
  g.block(black, [0, 0.824, 1.486], [0.048, 0.037, 0.018])
}

export function rack(ed: boolean) {
  const g = new Shapes()
  if (ed) deereRack(g)
  else collector(g)
  return g
}
