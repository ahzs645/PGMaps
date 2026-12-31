import * as T from 'three'
import { clamp, locate } from '../core/route'
import { center, ground } from '../core/trail'
import { indexOf, type Landscape, type StopId } from '../core/trip'
import {
  makeRiders,
  poseRider,
  steeringAngle,
  wheelCenter,
  wheelRadius,
  wheelTilt,
  inspectTyre,
  raiseHand,
  workOnMower,
  type RepairView,
} from './rider'
import { collectible } from './collectibles'
import { group, halfPi, Shapes, tau } from './shapes'
import { hoodCamera, motor, splash, tyre, wheelSize, wheelWidth, winch } from './vehicleParts'
import { green, red, bonnet, harmonyShape, hinge } from './vehicle/hood'
import { fixedCargo, rack, bracket, rackSupports } from './vehicle/cargo'
import { fenders, selectorPivot } from './vehicle/fenders'

const black = 0x18191c,
  trim = 0x424147,
  silver = 0xb9b7ab
const both = [-1, 1]
const rearZ = 0.508,
  rearX = 0.403

function dimensions(ed: boolean) {
  const wheelbase = ed ? 1.13 : 1.135
  return { wheelbase, frontX: ed ? 0.413 : 0.3875, frontZ: rearZ - wheelbase }
}
const rackSite = locate(indexOf('rack'))
const pulleyZ = [-0.549, 0.412]

function chassis(ed: boolean, axles: ReturnType<typeof dimensions>) {
  const g = new Shapes()
  const paint = ed ? green : red
  const { frontX, frontZ } = axles
  // Rails, transaxle, tie rods and the belt beneath the chassis.
  if (ed) g.block(black, [0, 0.609, -0.839], [0.407, 0.345, 0.042])
  g.block(black, [0, 0.315, -0.018], [0.386, 0.164, 1.623])
  g.block(trim, [0, 0.309, rearZ], [0.558, 0.178, 0.33])
  const y = wheelSize(false, ed)
  g.rod(black, [-frontX + 0.081, y, frontZ], [frontX - 0.081, y, frontZ], 0.039)
  g.rod(trim, [-rearX, 0.294, rearZ], [rearX, 0.294, rearZ], 0.054)
  g.rod(silver, [-0.34, y + 0.051, -0.513], [0.34, y + 0.051, -0.513], 0.012)
  g.block(paint, [0, 0.396, -0.083], [0.497, 0.086, 1.553])
  for (const z of pulleyZ) {
    if (ed) g.disc(0x8a8375, [0, 0.224, z], 0.099, 0.037)
    g.disc(black, [0, 0.22, z], 0.102, 0.017)
    g.disc(trim, [0, 0.201, z], 0.029, 0.02)
  }
  winch(g)
  fenders(g, ed)
  for (const sign of both) {
    g.block(0x252326, [sign * 0.101, 0.22, -0.065], [0.014, 0.018, 0.963])
    g.block(0x604c38, [sign * 0.219, 0.306, -0.075], [0.041, 0.079, 1.631])
    g.rod(black, [sign * 0.315, y, frontZ], [sign * 0.264, 0.322, -0.527], 0.023)
  }
  g.block(paint, [0, 0.589, 0.367], [0.41, 0.334, 0.444])
  g.soft(ed ? 0xf1bf2b : 0xb69471, [0, 0.772, 0.391], [0.541, 0.133, 0.475], 0.06)
  g.soft(ed ? 0xdeac23 : 0x252326, [0, 0.927, 0.61], [0.543, 0.362, 0.117], 0.057, [0.154, 0, 0])
  // Dash pod, throttle switch, digital meter and its lead.
  g.soft(ed ? 0x212727 : paint, [0, 0.666, -0.116], [0.48, 0.462, 0.216], 0.055)
  g.rod(black, [0, 0.615, -0.168], [0, 0.997, -0.104], 0.034)
  g.block(black, [0.124, 0.904, -0.131], [0.128, 0.036, 0.089], [0.11, 0, 0])
  g.block(0x78938c, [0.124, 0.922, -0.131], [0.104, 0.01, 0.071], [0.11, 0, 0])
  g.rod(black, [0.176, 0.912, -0.127], [0.221, 0.857, -0.072], 0.006)
  g.disc(0xf2c831, [-0.164, 0.892, -0.163], 0.024, 0.028)
  g.disc(0xeb3e2b, [-0.164, 0.913, -0.163], 0.018, 0.018)
  if (!ed) {
    rackSupports(g)
    g.rod(black, [0, 0.309, 0.644], [0, 0.339, 0.908], 0.043)
    g.ring(trim, [0, 0.343, 0.937], 0.047, 0.012, [halfPi, 0, 0])
  }
  return g
}

/** Wheel-local Z is the steering shaft. The rim and spokes rotate about
 * precisely the same axis used to solve the two hand positions. */
function steeringWheel() {
  const g = new Shapes()
  g.ring(black, [0, 0, 0], wheelRadius, 0.014)
  for (let j = 0; j < 3; j++) {
    const a = (tau * j) / 3
    g.rod(0x373638, [0, 0, 0.082], [wheelRadius * Math.sin(a), wheelRadius * Math.cos(a), 0], 0.013)
  }
  g.disc(black, [0, 0, 0.068], 0.036, 0.052, [halfPi, 0, 0])
  g.disc(silver, [0, 0, 0.04], 0.015, 0.006, [halfPi, 0, 0])
  g.block(0xf0a332, [0, -wheelRadius, 0.001], [0.022, 0.028, 0.031])
  return g
}

function gearLever() {
  const g = new Shapes()
  g.rod(black, [0, 0, 0], [0.046, 0.197, -0.017], 0.012)
  g.soft(0xf7791f, [0.046, 0.201, -0.017], [0.057, 0.078, 0.057], 0.023)
  g.disc(0xbf411b, [0.046, 0.232, -0.017], 0.021, 0.011)
  return g
}

// On the solo ride, a phone in a black zipped case sits inside the rim.
function navigatorCase() {
  const g = new Shapes()
  g.soft(0x17171a, [0, -0.026, 0.011], [0.171, 0.215, 0.053], 0.021)
  g.soft(0x4d4c50, [0, -0.026, -0.012], [0.161, 0.2, 0.017], 0.008)
  g.block(0x152327, [0, -0.026, -0.022], [0.145, 0.179, 0.009])
  g.block(0x7d8989, [0.078, 0.06, -0.019], [0.016, 0.026, 0.01])
  return g
}
function instruments() {
  const g = new Shapes()
  // Three green chevrons glow only with the ignition on.
  for (let j = 0; j < 3; j++) {
    for (const side of both)
      g.block(
        j === 0 ? 0x65fac4 : j === 1 ? 0x37c8aa : 0x278775,
        [side * 0.015, -0.059 + j * 0.032, -0.029],
        [0.042, 0.009, 0.003],
        [0, 0, side * 0.63],
      )
  }
  g.block(0x609e94, [0, 0.043, -0.029], [0.101, 0.003, 0.003])
  return g
}

// A tipped tyre or a rack on its side can touch the road far from its
// centre. Find the lowest contact on the same rutted ground the rider sees.
// Only used when parking the discarded rack and during the wheel repair.
const contact = new T.Vector3()
const origin = new T.Vector3()
type Surface = { land: Landscape; height?: (x: number, s: number) => number }
type WheelContact = Surface & { matrix: T.Matrix4; position: T.Vector3 }
const terrain = ({ land, height }: Surface, x: number, s: number) => (height ? height(x, s) : ground(land, x, s))
function restOnGround(mesh: T.Mesh, surface: Surface) {
  mesh.updateWorldMatrix(true, false)
  origin.setFromMatrixPosition(mesh.matrixWorld)
  const { position } = mesh.geometry.attributes
  let lift = -Infinity
  for (let i = 0; i < position.count; i++) {
    contact.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
    if (contact.y > origin.y) continue
    lift = Math.max(lift, terrain(surface, contact.x, -contact.z) - contact.y)
  }
  origin.y += lift
  mesh.parent?.worldToLocal(origin)
  mesh.position.copy(origin)
}

export function mower(parent: T.Group, ed: boolean) {
  const root = group(parent, ed ? 'Ed' : 'Michael')
  const enamel = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.41, metalness: 0.16 })
  const fabric = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.96 })
  const bright = new T.MeshBasicMaterial({ vertexColors: true })
  const axles = dimensions(ed)
  chassis(ed, axles).mesh('Bodywork', root, enamel)
  // Reuse the roadside find at its actual scale for both drive pulleys.
  // Only the selected disc comes off the shaft for the repair.
  const pulleys: T.Mesh[] = []
  if (!ed) {
    const disc = collectible('disc').mesh('Front pulley', root, enamel)
    disc.geometry.translate(0, -0.233, 0).scale(0.4, 0.4, 0.4)
    const rear = disc.clone()
    rear.name = 'Rear pulley'
    root.add(rear)
    pulleys.push(disc, rear)
  }
  const lid = group(root, 'Bonnet hinge', hinge)
  const cover = bonnet(ed).mesh('Bonnet', lid, enamel)
  cover.position.set(...hinge).negate()
  const camera = ed ? null : hoodCamera().mesh('Action camera', lid, fabric)
  if (camera) {
    camera.position.copy(cover.position)
    camera.position.y += harmonyShape(0, 0.932, -0.804)[1] - 0.932
  }
  const dirt = splash(ed).mesh('Mud spray', root, fabric)
  dirt.visible = false
  const engine = motor(ed).mesh('Engine and tank', root, enamel)
  engine.visible = false
  const bin = rack(ed).mesh('Cargo', root, fabric)
  const provisions = ed ? null : fixedCargo().mesh('Tool roll and spare fuel', root, fabric)
  // A failed support tips around the rack bracket, rather than the axle.
  bin.position.set(...bracket)
  bin.geometry.translate(-bin.position.x, -bin.position.y, -bin.position.z)
  // A broken rack stays behind when Michael rides away. Only its transform
  // changes, so the engine and WebGL can both use the original mesh.
  const abandoned = ed ? null : bin.clone()
  if (abandoned) {
    abandoned.name = 'Discarded rack'
    abandoned.visible = false
    // On its rear face with the lid to the right and the frame uppermost,
    // as at 33:18.
    abandoned.quaternion
      .setFromAxisAngle(new T.Vector3(0, 1, 0), 0.24)
      .multiply(new T.Quaternion().setFromEuler(new T.Euler(0, halfPi, -1.45, 'ZYX')))
    const {
      s,
      stage: { land },
    } = rackSite
    const x = center(land, s) - 2.16
    // Drop the same model onto its side once, clear of the tyre tracks.
    const bounds = new T.Box3().setFromObject(abandoned, true)
    const centre = bounds.getCenter(new T.Vector3())
    abandoned.position.set(x - centre.x, 0, -s - centre.z)
    parent.add(abandoned)
    restOnGround(abandoned, { land })
  }
  const wheel = group(root, 'Steering column', wheelCenter)
  steeringWheel().mesh('Three-spoke steering wheel', wheel, fabric)
  const phone = ed ? null : group(wheel, 'Navigation case')
  if (phone) navigatorCase().mesh('Phone mount', phone, fabric)
  const gps = phone ? instruments().mesh('Navigation display', phone, bright) : null
  const lever = gearLever().mesh('Transmission selector', root, enamel)
  lever.position.set(...selectorPivot(ed))
  const parts = makeRiders(root, ed, fabric, enamel)
  const { frontX, frontZ } = axles
  const gear = []
  for (const rear of [true, false]) {
    const geometry = tyre(rear, ed).geometry()
    const radius = wheelSize(rear, ed)
    const width = wheelWidth(rear, ed)
    for (const side of both) {
      const pivot = group(root, 'Axle', [side * (rear ? rearX : frontX), radius, rear ? rearZ : frontZ])
      if (!rear) {
        const hub = new Shapes()
        hub.rod(silver, [-side * 0.11, 0, 0], [side * width * 0.62, 0, 0], 0.013)
        hub.rod(trim, [-side * 0.118, 0, 0], [-side * 0.082, 0, 0], 0.031)
        hub.mesh('Front spindle', pivot, enamel)
      }
      const wheel = new T.Mesh(geometry, fabric)
      wheel.name = rear ? 'Rear tyre' : 'Front tyre'
      wheel.receiveShadow = wheel.castShadow = true
      pivot.add(wheel)
      gear.push({ pivot, wheel, rear, side, radius, width })
    }
  }
  // Both knobby rears are still mounted at 04:30. The loose yellow wheel
  // has the fine turf tread, and the right front spindle is bare at 04:33.
  const loose = ed ? gear.find((w) => !w.rear && w.side > 0) : null
  const contacts: WheelContact[] = []
  const surface: Surface = { land: 'shop' }
  const openingAngle = ed ? -1.21 : -1.07
  return {
    root,
    parts,
    bin,
    provisions,
    axles,
    openingAngle,
    gear,
    wheel,
    lid,
    engine,
    pulleys,
    lever,
    camera,
    phone,
    gps,
    dirt,
    abandoned,
    loose,
    contacts,
    surface,
  }
}

export type Mower = ReturnType<typeof mower>

// Probe the crown and two shoulders of a tyre at the bank and steer
// angles of this frame. On a deep rut the inner lugs meet the lip well
// before the centre of the tread reaches the bottom. Project the required
// lift onto the axle's vertical travel and allow a little tyre compression.
const normal = new T.Vector3()
function wheelRise(m: Mower, pivot: T.Group, width: number, radius: number) {
  const { x, z } = pivot.position
  const cos = Math.cos(pivot.rotation.y)
  const sin = Math.sin(pivot.rotation.y)
  const point = (dx: number, y: number, dz: number) => {
    contact
      .set(x + dx * cos + dz * sin, y, z - dx * sin + dz * cos)
      .applyQuaternion(m.root.quaternion)
      .add(m.root.position)
    return terrain(m.surface, contact.x, -contact.z) - contact.y
  }
  const shoulder = width * 0.36
  const depth = radius * 0.006
  return (
    Math.max(
      point(0, 0, 0),
      point(shoulder, depth, 0),
      point(-shoulder, depth, 0),
      point(0, radius * 0.01, radius * 0.14),
      point(0, radius * 0.01, -radius * 0.14),
    ) * normal.y
  )
}

export function placeMower(
  m: Mower,
  land: Landscape,
  s: number,
  x: number,
  steer: number,
  wobble: number,
  style: number,
  firstPerson: boolean,
) {
  const angle = -Math.atan((center(land, s + 1) - center(land, s - 1)) * 0.5) - steer * 0.16
  const sin = Math.sin(angle),
    cos = Math.cos(angle)
  m.surface.land = land
  const roadAt = (dx: number, dz: number) => terrain(m.surface, x + cos * dx + sin * dz, s + sin * dx - cos * dz)
  const { frontX, frontZ, wheelbase } = m.axles
  const fl = roadAt(-frontX, frontZ),
    fr = roadAt(frontX, frontZ)
  const bl = roadAt(-rearX, rearZ),
    br = roadAt(rearX, rearZ)
  const back = (bl + br) / 2,
    front = (fl + fr) / 2
  const bank = clamp(Math.atan(((fr - fl) / (2 * frontX) + (br - bl) / (2 * rearX)) / 2), -0.94, 0.94) - steer * 0.035
  const heave = back + (front - back) * (rearZ / wheelbase)
  m.root.position.set(x, heave + wobble, -s)
  m.root.rotation.set(Math.atan((front - back) / wheelbase), angle, bank, 'YXZ')
  m.wheel.rotation.set(wheelTilt, 0, steeringAngle(steer))
  const solo = style !== 0 && style !== 2
  if (m.phone) m.phone.visible = solo
  if (m.camera) m.camera.visible = solo
  poseRider(m.parts, style, steer, wobble, firstPerson)
  const turn = Math.tan(steer * 0.37)
  normal.set(0, 1, 0).applyQuaternion(m.root.quaternion)
  for (const { wheel, rear, pivot, side, radius, width } of m.gear) {
    wheel.rotation.x = -s / radius
    // Inner wheel turns more tightly than the outside one (Ackermann).
    pivot.rotation.y = rear ? 0 : -Math.atan(turn / (1 - (turn * side * frontX) / wheelbase))
    pivot.position.y = radius + clamp(wheelRise(m, pivot, width, radius), -0.067, 0.067) - 0.003
  }
}

type Mechanics = {
  gear: 'N' | 'L' | 'D'
  ignition: boolean
  service: boolean
  grime: number
  detached: boolean
  broken?: boolean
}

export function updateMechanics(m: Mower, { gear, ignition, service, grime, detached, broken = false }: Mechanics) {
  m.engine.visible = service
  m.lid.rotation.x = service ? m.openingAngle : 0
  m.lever.rotation.x = gear === 'L' ? 0.42 : gear === 'D' ? -0.44 : 0
  if (m.gps) m.gps.visible = ignition
  m.dirt.visible = grime > 0.35 && !service
  if (m.abandoned) m.abandoned.visible = detached
  for (let i = 0; i < m.pulleys.length; i++) {
    m.pulleys[i].position.set(0, 0.224, pulleyZ[i])
    m.pulleys[i].rotation.set(halfPi, 0, 0)
  }
  if (m.loose) {
    const { wheel } = m.loose
    wheel.position.set(0, 0, 0)
    wheel.rotation.set(m.root.position.z / m.loose.radius, 0, 0)
    if (broken) parkWheel(m, 0)
    else if (m.contacts.length) m.contacts.length = 0
  }
}

// A wheel on its side at the back of Ed's mower, then stood up for
// inspection. Only the wheel's own transform changes. The three loaded
// tyres retain their original contact instead of banking through the dirt.
const level = new T.Quaternion()
function parkWheel(ed: Mower, lift: number) {
  const { wheel, pivot } = ed.loose!
  wheel.position.set(2.2, 0.27, 1.125)
  ed.root.localToWorld(wheel.position)
  pivot.worldToLocal(wheel.position)
  pivot.getWorldQuaternion(level)
  wheel.rotation.set(0, ed.root.rotation.y - 0.36, halfPi * (1 - lift), 'YXZ')
  wheel.quaternion.premultiply(level.invert())
  // The tyre is static for most of this shot. Cache its two end poses,
  // keeping exact contact during the lift and when scrubbing along the road.
  if (lift === 0 || lift === 1) {
    const previous = ed.contacts[lift]
    wheel.updateWorldMatrix(true, false)
    if (
      previous?.land === ed.surface.land &&
      previous.height === ed.surface.height &&
      previous.matrix.equals(wheel.matrixWorld)
    ) {
      wheel.position.copy(previous.position)
      return
    }
    ed.contacts[lift] = { ...ed.surface, matrix: wheel.matrixWorld.clone(), position: new T.Vector3() }
    restOnGround(wheel, ed.surface)
    ed.contacts[lift].position.copy(wheel.position)
    return
  }
  restOnGround(wheel, ed.surface)
}

export function inspectWheel(red: Mower, ed: Mower, time: number, lift = 1) {
  if (!ed.loose) return
  if (lift) parkWheel(ed, clamp(lift))
  const height = (x: number, s: number) => terrain(ed.surface, x, s)
  inspectTyre(red.parts, ed.loose.wheel, height, time, ed.root.rotation.y - 0.36, clamp(lift))
  raiseHand(ed.parts, height, time)
}

const workAt = new T.Vector3(),
  left = new T.Vector3(),
  right = new T.Vector3()
/** Keep the repair in the same scene as the ride. A grip follows the
 * actual component's transform, including the angle of the failed rack. */
export function repairMower(m: Mower, id: StopId, time: number, replay: number | null): RepairView | undefined {
  if (!m.pulleys.length) return
  const { root, bin, surface, parts } = m
  const motion = Math.sin(time * 3.4)
  const pose = (x: number, z: number, turn: number, work: RepairView) => {
    root.localToWorld(workAt.set(x, 0, z))
    workOnMower(parts, workAt, root.rotation.y + turn, work, left, right, time, (x, s) => terrain(surface, x, s))
    return work
  }
  if ((id === 'fuse' || id === 'fuel' || id === 'second') && m.engine.visible) {
    const side = id === 'fuse' ? -1 : 1
    const brace = side < 0 ? left : right
    const hand = side < 0 ? right : left
    root.localToWorld(brace.set(side * 0.165, 0.84, -0.602))
    if (id === 'fuse') hand.set(-0.098, 0.861 + 0.011 * motion, -0.32)
    else if (id === 'fuel') hand.set(0.089, 0.878, -0.316)
    else hand.set(0.085 + 0.021 * motion, 0.873, -0.503)
    root.localToWorld(hand)
    return pose(side * 0.712, -0.46, side * halfPi, 'hood')
  }
  if (id === 'mud' || id === 'rack' || id === 'bolt') {
    if (!bin.visible || (id === 'bolt' && replay !== null && replay >= 1608)) return
    bin.localToWorld(left.set(-0.536, 0.768 - bracket[1], 0.907 - bracket[2]))
    bin.localToWorld(right.set(-0.536, 0.786 - bracket[1], 1.205 - bracket[2] + 0.034 * motion))
    return pose(-1.173, 1.076, -halfPi, 'rear')
  }
  if (id === 'pulley' || id === 'spacer' || id === 'second') {
    const shaft = id === 'second' ? 1 : 0
    const disc = m.pulleys[shaft]
    const z = pulleyZ[shaft]
    disc.position.set(0.8, 0.47 + 0.024 * motion, z)
    disc.rotation.set(1.076 + 0.153 * motion, 0.415, -0.34 * motion, 'YXZ')
    disc.localToWorld(left.set(-0.094, 0, 0))
    disc.localToWorld(right.set(0.094, 0, 0))
    return pose(1.033, z + 0.532, 0.415, 'ground')
  }
}
