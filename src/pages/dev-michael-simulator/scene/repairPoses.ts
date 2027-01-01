import * as T from 'three'
import { clamp } from '../core/route'
import { ground } from '../core/trail'
import { inspectUnderside, poseRider, standByMower, workOnMower } from './rider'
import { halfPi, Shapes, type Point } from './shapes'
import type { Mower } from './vehicle'
import type { RenderSettings } from './view'

type Settings = Pick<RenderSettings, 'camera' | 'orbit' | 'pitch' | 'reduceMotion'>

const steel = 0xc6c4b8,
  black = 0x222327,
  trim = 0x434348,
  redCase = 0xb7322b
/** Hand tools seen at 15:18 and 16:12. Each origin is the working end,
 * so turning the spanner or the chuck leaves the contact in place. */
function tools(red: Mower, ed: Mower) {
  const arm = new Shapes()
  arm.ring(steel, [0, 0, 0], 0.023, 0.007, [halfPi, 0, 0])
  arm.rod(steel, [-0.021, 0, 0], [-0.208, 0, 0], 0.011)
  arm.ring(steel, [-0.222, 0, 0], 0.017, 0.006, [halfPi, 0, 0])
  const wrench = arm.mesh('Steering spanner', ed.root, ed.engine.material)
  const hub = red.gear.find((g) => !g.rear && g.side < 0)!
  const body = new Shapes()
  body.rod(black, [0, 0.103, 0], [0, 0.233, 0], 0.042)
  body.rod(redCase, [0, 0.151, 0], [0, 0.222, 0], 0.046)
  body.ring(steel, [0, 0.123, 0], 0.038, 0.007, [halfPi, 0, 0])
  body.soft(trim, [-0.078, 0.195, 0], [0.12, 0.045, 0.053], 0.017)
  body.soft(black, [-0.166, 0.188, 0], [0.072, 0.148, 0.106], 0.015)
  body.block(redCase, [-0.166, 0.199, 0.053], [0.048, 0.096, 0.004])
  for (let i = 0; i < 3; i++) body.block(steel, [-0.166, 0.176 + i * 0.017, 0.056], [0.037, 0.006, 0.002])
  const drill = body.mesh('Axle drill', hub.pivot, red.engine.material)
  const head = new Shapes()
  head.disc(black, [0, 0.085, 0], 0.029, 0.063)
  head.disc(steel, [0, 0.05, 0], 0.019, 0.017)
  head.rod(steel, [0, 0, 0], [0, 0.047, 0], 0.005)
  for (let i = 0; i < 6; i++) head.block(trim, [0, 0.085, 0], [0.064, 0.053, 0.009], [0, (i * Math.PI) / 6, 0])
  const chuck = head.mesh('Chuck', drill, red.engine.material)
  wrench.visible = drill.visible = false
  return { hub, wrench, drill, chuck }
}

/** The film cuts from green steering repairs to Ed at the exposed red
 * axle, then much later to Michael checking his own repaired pulley. The
 * exact camera and axle side are estimates. Every pose uses the normal
 * ride meshes. placeMower and updateMechanics set the ride first, then
 * these brief shots apply only the changes needed for this film time. */
export function createRepairPoses(red: Mower, ed: Mower) {
  const { hub, wrench, drill, chuck } = tools(red, ed)
  const eye = new T.Vector3(),
    target = new T.Vector3(),
    at = new T.Vector3(),
    left = new T.Vector3(),
    right = new T.Vector3()
  const offset = new T.Spherical()
  const pulleyAxis = new T.Vector3(0, 1, 0)
  const edTee = ed.parts.findIndex((p) => p.outfit === 'blueTee')
  const riding = ed.parts.findIndex((p) => p.outfit === 'ed')
  const white = red.parts.findIndex((p) => p.outfit === 'finale')
  const floor = (m: Mower, x: number, s: number) => m.surface.height?.(x, s) ?? ground(m.surface.land, x, s)
  return (replay: number | null, settings: Settings, portrait = false) => {
    wrench.visible = drill.visible = false
    hub.wheel.visible = true
    if (replay === null || settings.camera === 'Driver') return null
    if (replay >= 1998 && replay < 2004.5 && red.abandoned) {
      // At 33:18 the camera sits in the gravel beside the rack and watches
      // him ride on without it.
      const rack = red.abandoned.position
      eye.set(rack.x + (portrait ? 0.62 : 0.97), 0, rack.z + (portrait ? 2.6 : 1.83))
      eye.y = floor(red, eye.x, -eye.z) + 0.17
      target.copy(eye).add(at.set(0.09, 0.17, -1).applyAxisAngle(pulleyAxis, settings.orbit))
      target.y += settings.pitch
      return { shot: 'rack', eye, target }
    }
    // Ed is off his seat for the flat battery at 03:15 and the jump start.
    const flat = replay >= 197 && replay < 202
    const jump = replay >= 219 && replay < 231
    const spin = replay >= 1738 && replay < 1752
    // At 29:23 he stands at the nose of the mower, stretching his back.
    const rest = replay >= 1762.8 && replay < 1765
    const axle = replay >= 970 && replay < 988
    const checks = (replay >= 907 && replay < 947) || (replay >= 952 && replay < 959) || (replay >= 964 && replay < 970)
    if (!spin && !axle && !checks && !flat && !jump && !rest) return null
    const rig = checks || flat || jump ? ed : red
    const worker = spin || rest ? red : ed
    const { root } = rig
    const time = settings.reduceMotion ? 0 : replay
    const height = (x: number, s: number) => floor(rig, x, s)
    poseRider(worker.parts, spin || rest ? white : flat || jump ? riding : edTee, 0, 0, false)
    const shot = (shot: string, from: Point, aim: Point) => {
      root.localToWorld(target.set(...aim))
      root.localToWorld(eye.set(...from))
      offset.setFromVector3(eye.sub(target))
      offset.theta += settings.orbit
      offset.phi = clamp(offset.phi - settings.pitch, 0.15, Math.PI - 0.05)
      if (portrait) offset.radius *= 1.44
      eye.setFromSpherical(offset).add(target)
      eye.y = Math.max(eye.y, height(eye.x, -eye.z) + 0.085)
      if (portrait) target.y -= 0.12 * offset.radius
      return { shot, eye, target }
    }

    const work = (position: Point, turn: number, task: 'hood' | 'ground') => {
      root.localToWorld(at.set(...position))
      workOnMower(worker.parts, at, root.rotation.y + turn, task, left, right, time, height)
    }

    if (flat || jump) {
      const side = flat ? 1 : -1
      const reach = -0.66 + 0.04 * Math.sin(time * 3.1)
      root.localToWorld(left.set(0.149 * side, 0.86, flat ? -0.4 : reach))
      root.localToWorld(right.set(0.12 * side, 0.87, flat ? reach : -0.4))
      if (flat) {
        work([0.735, 0, -0.49], halfPi, 'hood')
        return shot('battery', [-0.62, 3.05, 0.62], [0.2, 0.62, -0.55])
      }
      // Ed stands across the open hood, with the red mower off to the right.
      work([-0.735, 0, -0.49], -halfPi, 'hood')
      return shot('jump', [1.92, 1.46, -0.27], [-0.26, 0.93, -1.02])
    }

    if (axle) {
      // The front wheel is off. Work at the end of the actual exposed
      // spindle and move both hands with the driver as Ed applies pressure.
      hub.wheel.visible = false
      drill.visible = true
      drill.position.set(-hub.width * 0.46, 0.013 + 0.003 * (1 + Math.sin(time * 2.8)), 0)
      drill.rotation.z = 0.034 * Math.sin(time * 3.25)
      chuck.rotation.y = time * 22
      drill.localToWorld(left.set(-0.092, 0.195, -0.018))
      drill.localToWorld(right.set(0.048, 0.153, 0.023))
      work([-1.036, 0, -0.668], -halfPi, 'ground')
      return shot('drill', [-0.677, 0.308, -1.251], [-0.537, 0.311, -0.625])
    }

    if (spin && replay >= 1743) {
      root.localToWorld(left.set(-0.206, 1.0, -0.657))
      root.localToWorld(right.set(-0.144, 1.001, -0.351))
      work([-0.742, 0, -0.49], -halfPi, 'hood')
      return shot('test', [-1.29, 1.41, -3.01], [-0.373, 0.976, -0.432])
    }

    if (spin || (replay >= 916.5 && replay < 927)) {
      if (spin) {
        const disc = red.pulleys[0]
        // Push on the rim, release it and let the pulley coast while
        // Michael reaches back for the next turn. No frame delta or
        // stored angular momentum, so every seek lands on the same pose.
        const cycles = (time ? time - 1738 : 0) * 0.72
        const phase = cycles % 1
        const push = clamp(phase * 5)
        const release = clamp((phase - 0.2) / 0.8)
        const turn = 0.52 * (Math.floor(cycles) * 3 + push + 2 * release * (2 - release))
        disc.rotation.set(halfPi, turn, 0, 'YXZ')
        right.set(-0.089, -0.072 - 0.036 * Math.sin(release * Math.PI), 0.082)
        right.applyAxisAngle(pulleyAxis, 0.52 * (push - release) - 0.26).add(disc.position)
        root.localToWorld(right)
      } else {
        wrench.visible = true
        wrench.position.set(-0.232, 0.231, -0.515)
        wrench.rotation.set(0, 1.258 + 0.152 * Math.sin(time * 4), 0.396, 'YXZ')
        wrench.localToWorld(right.set(-0.163, 0, 0))
      }
      inspectUnderside(worker.parts, 0, time, { height, grip: right, spin })
      // Pull back between the axles on narrow screens so the near tyre
      // cannot hide the working hand or the pulley.
      if (portrait) {
        return spin
          ? shot('spin', [0.505, 0.095, -0.339], [-0.24, 0.175, -0.283])
          : shot('linkage', [0.478, 0.095, -0.368], [-0.307, 0.175, -0.283])
      }
      return spin
        ? shot('spin', [0.388, 0.069, -0.388], [-0.221, 0.173, -0.352])
        : shot('linkage', [0.225, 0.071, -0.523], [-0.267, 0.164, -0.307])
    }

    if (rest) {
      standByMower(worker.parts, height, time, [-0.55, 0, -1.22])
      return shot('stretch', [6.1, 1.35, -0.2], [0, 0.75, -0.35])
    }

    if (replay >= 937 && replay < 947) {
      const hand = standByMower(worker.parts, height, time)
      if (hand) {
        wrench.visible = true
        root.worldToLocal(hand.getWorldPosition(at))
        wrench.rotation.set(0.13 * Math.sin(time * 2.63), 0.06, -halfPi - 0.116)
        wrench.position.set(0.163, 0, 0).applyQuaternion(wrench.quaternion).add(at)
      }
      return shot('stand', [0.443, 1.145, -3.465], [-0.537, 0.878, -0.314])
    }
    if (replay >= 952 && replay < 959) {
      root.localToWorld(left.set(0.124, 0.891, -0.381))
      root.localToWorld(right.set(0.133, 0.877, -0.635 + 0.031 * Math.sin(time * 3.4)))
      work([0.714, 0, -0.48], halfPi, 'hood')
      return shot('service', [1.281, 1.532, -2.797], [0.33, 0.845, -0.411])
    }

    if (replay >= 964) {
      const wheel = ed.loose!
      wheel.pivot.localToWorld(left.set(wheel.width * 0.28, wheel.radius + 0.043, 0.014))
      wheel.pivot.localToWorld(right.set(wheel.width * 0.923, 0.04, -0.114 + 0.015 * Math.sin(time * 4.8)))
      work([1.007, 0, -0.597], halfPi, 'ground')
      return shot('tyre', [1.166, 0.935, -2.211], [0.564, 0.517, -0.526])
    }

    root.localToWorld(left.set(0.149, 0.354, -1.093))
    root.localToWorld(right.set(-0.184, 0.31 + 0.037 * Math.sin(time * 3.8), -1.01))
    work([0, 0, -1.614], Math.PI, 'ground')
    return shot('nose', [2.45, 1.244, -2.41], [0, 0.611, -0.683])
  }
}
