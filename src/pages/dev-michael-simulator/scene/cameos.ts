import * as T from 'three'
import { clamp, locate, type Location } from '../core/route'
import { escortStart, escortEnd, approachShot } from './approach'
import { center, ground } from '../core/trail'
import { indexOf, RETURN, type StopId } from '../core/trip'
import { letters } from './buildings'
import { group, halfPi, Shapes } from './shapes'
import { arch, runningGear, section } from './truck'

// Short cutaways in the supplied film. Dimensions and parking positions
// are illustrative. All three use the CC0 wheel profile from truck.ts.
const shots = {
  farewell: { name: 'Beatty van', axle: 1.91, ahead: 6.5, offset: 5.05, yaw: -2.19, paint: 0x334260 },
  linus: { name: 'Pass rescue', axle: 1.4, ahead: 6.2, offset: -1.65, yaw: 3.24, paint: 0x445661 },
  security: { name: 'Security escort', axle: 1.4, ahead: 7.4, offset: 1.6, yaw: -0.05, paint: 0x959ca3 },
}
type Cameo = keyof typeof shots
const trim = 0x1b2029,
  glass = 0x203448,
  chrome = 0xb5c4cd

function shot(loc: Location, time: number | null): Cameo | null {
  if (time === null) return null
  switch (loc.stop.id) {
    case 'beatty':
      return time >= 1357.5 && time < RETURN ? 'farewell' : null
    case 'second':
      // He leaves to weld the pulley. Headlights reappear after dark.
      return (time >= 2162 && time < 2170) || (time >= 2175 && time < 2182) ? 'linus' : null
    case 'overlook':
      return time >= escortStart && time < escortEnd ? 'security' : null
    default:
      return null
  }
}

// Software WebGL omits the sun shadow map. Fade from the four tyre
// contacts out past the sill and drape the patch on the road when parked.
function contactShadow(half: number, axle: number) {
  const patch = new T.PlaneGeometry(3.3, 2 * half + 1.12, 22, 40).rotateX(-halfPi)
  const { position } = patch.attributes
  const rgba = new Float32Array(position.count * 4)
  for (let i = 0; i < position.count; i++) {
    const x = Math.abs(position.getX(i)),
      z = Math.abs(position.getZ(i))
    const tyre = Math.hypot(x - 0.856, z - axle)
    const hull = Math.hypot(x / 1.65, Math.max(0, z - axle * 0.77) / (half + 0.56 - axle * 0.77))
    rgba[4 * i + 3] = Math.max(0.78 * clamp(1 - tyre * 2.4), 0.47 * clamp(1 - hull * hull))
  }
  patch.setAttribute('color', new T.BufferAttribute(rgba, 4))
  const shadow = new T.Mesh(
    patch,
    new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }),
  )
  shadow.name = 'Tyre contact'
  shadow.userData.webOnly = true
  return shadow
}

function vehicle(root: T.Group, kind: Cameo, stop: StopId) {
  const { name, paint, axle } = shots[kind]
  const van = kind === 'farewell'
  const rescue = kind === 'linus'
  const body = group(root, name)
  const g = new Shapes()
  const half = van ? 2.96 : 2.34
  const cowl = van ? -2.2 : -1.36
  const pillar = van ? -1.48 : -0.765
  const roof = van ? 2.55 : 1.785
  const sill = van ? 1.23 : 1.108
  const top = roof - (van ? 0.281 : 0.14)
  const rear = half - (van ? 0.06 : 0.217)
  const radius = van ? 0.36 : 0.385
  runningGear(g, van, -axle, axle, van ? 0x41434a : chrome)
  section(
    g,
    paint,
    [
      [-half, 0.442],
      ...arch(-axle, radius, 0.442),
      ...arch(axle, radius, 0.442),
      [half, 0.442],
      [half, sill],
      [cowl, sill],
      [-half + 0.104, sill - 0.165],
      [-half, sill - 0.25],
    ],
    1.92,
    0,
    0.027,
  )
  section(
    g,
    paint,
    [
      [cowl, sill - 0.015],
      [half, sill - 0.015],
      [rear, roof - 0.088],
      [pillar + 0.09, roof - 0.088],
      [pillar, top],
    ],
    1.857,
    0,
    0.037,
  )
  g.soft(paint, [0, roof - 0.095, (pillar + rear) / 2], [1.859, 0.19, rear - pillar], 0.084)
  g.soft(trim, [0, 0.494, -half], [1.988, 0.199, 0.175], 0.042)
  g.soft(trim, [0, 0.494, half], [1.988, 0.164, 0.185], 0.035)
  const slope = Math.atan2(pillar - cowl, top - sill)
  const hatch = Math.atan2(rear - half, top - sill)
  const mid = (top + sill) / 2
  g.block(
    0x3f6175,
    [0, mid, (cowl + pillar) / 2 - 0.051],
    [1.749, Math.hypot(top - sill, pillar - cowl), 0.052],
    [slope, 0, 0],
  )
  g.block(
    glass,
    [0, mid, (rear + half) / 2 + 0.068],
    [1.602, Math.hypot(top - sill, rear - half), 0.058],
    [hatch, 0, 0],
  )
  g.block(trim, [0, sill + 0.109, half + 0.105], [0.666, 0.029, 0.022], [0, 0, 0.091])
  g.block(0xb3272d, [0, top + 0.039, rear + 0.152], [0.614, 0.043, 0.071])
  g.block(chrome, [0, 0.989, half + 0.042], [0.726, 0.055, 0.08])
  g.block(0x77808d, [0, 0.869, half + 0.039], [0.336, 0.139, 0.027])
  if (kind === 'security') letters(g, 'SECURITY', 0, 0.679, half + 0.06, 0.136, trim)

  const headlamps = new Shapes()
  for (const side of [-1, 1]) {
    const x = side * 0.968
    const seam = van ? -0.84 : 0.004
    section(
      g,
      0x35506b,
      [
        [cowl + 0.08, sill],
        [seam - 0.076, sill],
        [seam - 0.112, top],
        [pillar + 0.033, top],
      ],
      0.029,
      x,
    )
    section(
      g,
      glass,
      [
        [seam, sill],
        [half - 0.155, sill + 0.052],
        [rear - 0.118, top],
        [seam - 0.037, top],
      ],
      0.029,
      x,
    )
    g.block(trim, [x * 1.015, mid, van ? 0.749 : 1.071], [0.016, top - sill, 0.089])
    g.block(trim, [x * 1.014, 0.638, 0], [0.033, 0.142, 2 * axle - 0.911])
    g.block(trim, [x * 1.024, (sill + 0.53) / 2, seam - 0.044], [0.011, sill - 0.53, 0.013])
    for (const z of [seam - 0.21, van ? seam + 0.142 : 0.912]) {
      g.block(van ? trim : chrome, [x * 1.027, sill - 0.084, z], [0.027, 0.047, 0.176])
    }
    if (van) g.block(trim, [x * 1.027, sill - 0.106, 1.802], [0.02, 0.036, 1.938])
    else g.block(chrome, [side * 0.726, roof + 0.024, 0.711], [0.064, 0.057, 2.366])
    g.rod(trim, [x, sill, cowl + 0.227], [side * 1.092, sill + 0.102, cowl + 0.227], 0.041)
    g.soft(trim, [side * 1.092, sill + 0.147, cowl + 0.227], [0.171, van ? 0.314 : 0.149, 0.103], 0.028)
    g.block(0xa1bdd4, [side * 1.092, sill + 0.152, cowl + 0.281], [0.137, van ? 0.245 : 0.111, 0.01])
    g.block(0x91212b, [side * 0.874, 0.955, half + 0.018], [0.177, 0.36, 0.077])
    g.block(chrome, [side * 0.874, 1.028, half + 0.069], [0.169, 0.096, 0.031])

    // The compact SUV at 36:06 has a chrome surround, low fog lights
    // and a warm and a cool headlamp. Unlit lenses survive the night cut
    // in both the live engine and the software rendering path.
    g.block(trim, [side * 0.725, 0.828, -half - 0.033], [0.417, 0.175, 0.074], [0, 0, -side * 0.102])
    const lens = rescue ? headlamps : g
    const tint = rescue ? (side < 0 ? 0xffefba : 0xe9f8f7) : 0xe8eff1
    lens.block(tint, [side * 0.738, 0.831, -half - 0.077], [0.346, 0.121, 0.037], [0, 0, -side * 0.102])
    if (rescue) {
      headlamps.disc(0xffffff, [side * 0.78, 0.824, -half - 0.1], 0.08, 0.032, [halfPi, 0, 0])
      g.disc(chrome, [side * 0.802, 0.515, -half - 0.082], 0.064, 0.031, [halfPi, 0, 0])
    }
    g.rod(chrome, [side * 0.409, 0.622, -half - 0.065], [side * 0.49, 0.923, -half - 0.065], 0.023)
  }
  g.block(trim, [0, 0.772, -half - 0.033], [0.908, 0.315, 0.039])
  for (const y of [0.622, 0.891]) g.block(chrome, [0, y, -half - 0.07], [y < 0.7 ? 0.83 : 0.979, 0.044, 0.021])
  g.mesh(name + ' body', body, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.56, metalness: 0.12 }))
  if (rescue) {
    const lights = headlamps.mesh('Headlights', body, new T.MeshBasicMaterial({ vertexColors: true }))
    lights.castShadow = lights.receiveShadow = false
  }
  const shadow = contactShadow(half, axle)
  body.add(shadow)
  const loc = locate(indexOf(stop))
  park(body, shadow, kind === 'security' ? approachShot(loc, escortStart) : loc, kind)
  body.visible = false
  return body
}

function park(
  body: T.Group,
  shadow: ReturnType<typeof contactShadow> | null,
  { stage: { land }, s }: Location,
  kind: Cameo,
) {
  const { ahead, offset, axle } = shots[kind]
  const row = s + ahead
  const yaw = kind === 'security' ? -Math.atan((center(land, row + 1) - center(land, row - 1)) * 0.5) : shots[kind].yaw
  const x = center(land, row) + offset
  const c = Math.cos(yaw),
    t = Math.sin(yaw)
  const tyre = (dx: number, dz: number) => ground(land, x + c * dx + t * dz, row + t * dx - c * dz)
  const fl = tyre(-0.856, -axle),
    fr = tyre(0.856, -axle),
    bl = tyre(-0.856, axle),
    br = tyre(0.856, axle)
  body.position.set(x, (fl + fr + bl + br) / 4, -row)
  body.rotation.set(
    Math.atan((fl + fr - bl - br) / (4 * axle)),
    yaw,
    Math.atan((fr + br - fl - bl) / (4 * 0.856)),
    'YXZ',
  )
  // The asphalt under the escort has one constant grade, so its
  // body-local patch remains valid as the car moves along the road.
  if (!shadow) return
  const verts = shadow.geometry.attributes.position
  const p = new T.Vector3(),
    inverse = body.quaternion.clone().invert()
  for (let i = 0; i < verts.count; i++) {
    p.set(verts.getX(i), 0, verts.getZ(i)).applyQuaternion(body.quaternion)
    p.y = ground(land, x + p.x, row - p.z) + (land === 'pass' ? 0.043 : 0.011) - body.position.y
    p.applyQuaternion(inverse)
    verts.setXYZ(i, p.x, p.y, p.z)
  }
}

/** The guard waits beside the car at 38:01 and drives off at 38:05. A plain
 * dark uniform and cap, at the size of the riders. */
function guard(body: T.Group) {
  const cloth = 0x20242c,
    boots = 0x15161a,
    skin = 0xc98f6b
  const g = new Shapes()
  for (const side of [-1, 1]) {
    g.soft(boots, [side * 0.115, 0.055, -0.04], [0.105, 0.11, 0.28], 0.035)
    g.rod(cloth, [side * 0.112, 0.09, 0], [side * 0.098, 0.5, 0.012], 0.066)
    g.rod(cloth, [side * 0.098, 0.48, 0.012], [side * 0.082, 0.9, 0], 0.084)
    g.rod(cloth, [side * 0.2, 1.42, 0], [side * 0.285, 1.14, side < 0 ? 0.05 : -0.02], 0.055)
  }
  // One hand on the belt, the other up at the radio on his shoulder.
  g.rod(cloth, [0.285, 1.14, -0.02], [0.2, 0.96, -0.12], 0.045)
  g.stone(skin, [0.19, 0.95, -0.13], [0.045, 0.045, 0.045])
  g.rod(cloth, [-0.285, 1.14, 0.05], [-0.17, 1.33, -0.14], 0.045)
  g.stone(skin, [-0.16, 1.36, -0.15], [0.045, 0.045, 0.045])
  g.soft(boots, [-0.13, 1.41, -0.135], [0.05, 0.09, 0.035], 0.012)
  g.soft(cloth, [0, 1.19, 0], [0.4, 0.56, 0.24], 0.09)
  g.soft(boots, [0, 0.92, 0], [0.37, 0.07, 0.26], 0.03)
  g.block(chrome, [0.09, 1.31, -0.121], [0.045, 0.055, 0.008])
  g.rod(skin, [0, 1.44, 0], [0, 1.53, 0], 0.052)
  g.oval(skin, [0, 1.62, 0], [0.083, 0.115, 0.1])
  g.block(boots, [0, 1.635, -0.093], [0.135, 0.032, 0.02])
  g.oval(boots, [0, 1.7, 0.005], [0.093, 0.06, 0.112])
  g.soft(boots, [0, 1.69, -0.13], [0.13, 0.018, 0.12], 0.008)
  const mesh = g.mesh('Guard', body, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }))
  mesh.position.set(-2.75, 0, 1.72)
  mesh.rotation.y = -2.5
  return mesh
}

/** Install all geometry before the live engine takes its scene snapshot.
 * Reuse the same bodies and shadows at every seek. */
export function createCameos() {
  const root = new T.Group()
  root.name = 'Replay vehicles'
  const cast = {
    farewell: vehicle(root, 'farewell', 'beatty'),
    linus: vehicle(root, 'linus', 'second'),
    security: vehicle(root, 'security', 'overlook'),
  }
  const officer = guard(cast.security)
  let showing: Cameo | null = null
  return {
    root,
    update(loc: Location, replay: number | null) {
      const next = shot(loc, replay)
      if (next === 'security') {
        park(cast.security, null, loc, 'security')
        officer.visible = replay! < 2285.4
      }
      if (next !== showing) {
        if (showing) cast[showing].visible = false
        if (next) cast[next].visible = true
        showing = next
      }
      return next
    },
  }
}
