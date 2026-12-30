import * as T from 'three'
import { afterAll, describe, expect, it } from 'vitest'
import { replayAt } from '../core/route'
import { center, ground } from '../core/trail'
import { createRepairPoses } from './repairPoses'
import { michaelStyle } from './rider'
import { disposeScene } from './shapes'
import { mower, placeMower, updateMechanics } from './vehicle'

const scene = new T.Group()
const red = mower(scene, false)
const ed = mower(scene, true)
const pose = createRepairPoses(red, ed)
const spanner = scene.getObjectByName('Steering spanner')!
const driver = scene.getObjectByName('Axle drill')!
const chuck = driver.getObjectByName('Chuck')!
const axle = red.gear.find((g) => !g.rear && g.side < 0)!
const settings = { camera: 'Chase', orbit: 0, pitch: 0, reduceMotion: false } as const
type Options = Partial<Parameters<typeof pose>[1]> & { portrait?: boolean }

function frame(time: number | null, options: Options = {}) {
  const {
    stage: { land },
    s,
    index,
  } = replayAt(time ?? 918)
  const es = s + (time !== null && time >= 970 ? 9.2 + Math.sin(time * 0.44) * 0.94 : 2.76)
  const parked = { gear: 'N', ignition: false, service: false, detached: false, grime: 0 } as const
  placeMower(red, land, s, center(land, s), 0, 0, michaelStyle(index, time), options.camera === 'Driver')
  placeMower(ed, land, es, center(land, es) - 1.08, Math.sin(es * 0.076) * 0.157, 0, 0, false)
  updateMechanics(red, parked)
  updateMechanics(ed, { ...parked, service: time !== null && time >= 952 && time < 959 })
  const shot = pose(time, { ...settings, ...options }, options.portrait)
  scene.updateMatrixWorld(true)
  return shot
}

function hand(worker: typeof red, reference: T.Object3D, side = 1) {
  const part = worker.parts.find((p) => p.rider.visible)!
  return reference.worldToLocal(part.arms[side].grip.getWorldPosition(new T.Vector3()))
}

afterAll(() => disposeScene(scene))

describe('Film repair poses', () => {
  it.each([
    [199, 'battery'],
    [224, 'jump'],
    [912, 'nose'],
    [918, 'linkage'],
    [924, 'linkage'],
    [936, 'nose'],
    [942, 'stand'],
    [954, 'service'],
    [966, 'tyre'],
    [972, 'drill'],
    [984, 'drill'],
    [1738, 'spin'],
    [1740, 'spin'],
    [1746, 'test'],
  ] as const)('grounds the worker and keeps arm lengths fixed at %s', (time, shot) => {
    const view = frame(time)!
    expect(view.shot).toBe(shot)
    const worker = time >= 1738 ? red : ed
    const active = worker.parts.filter((p) => p.rider.visible)
    expect(active).toHaveLength(1)
    const [part] = active
    expect(part.seated.visible).toBe(false)
    expect(part.shell.visible).toBe(false)
    expect(part.outfit).toBe(time < 300 ? 'ed' : worker === ed ? 'blueTee' : 'finale')
    expect(part.kneeling?.visible).toBe(['nose', 'tyre', 'drill'].includes(shot))
    for (const { upper, lower, grip } of part.arms) {
      expect(upper.position.distanceTo(lower.position)).toBeCloseTo(0.304, 6)
      expect(lower.position.distanceTo(grip.position)).toBeCloseTo(0.337, 6)
    }
    const h = (v: T.Vector3) => v.y - ground(worker.surface.land, v.x, -v.z)
    const vertex = new T.Vector3()
    let lowest = Infinity
    part.rider.traverseVisible((o) => {
      if (!(o instanceof T.Mesh)) return
      const points = o.geometry.attributes.position
      for (let i = 0; i < points.count; i++)
        lowest = Math.min(lowest, h(vertex.fromBufferAttribute(points, i).applyMatrix4(o.matrixWorld)))
    })
    expect(Math.abs(lowest)).toBeLessThan(0.025)
    expect(h(view.eye)).toBeGreaterThan(0.08)
    if (shot === 'linkage' || shot === 'stand') {
      expect(spanner.visible).toBe(true)
      expect(hand(ed, spanner).distanceTo(new T.Vector3(-0.163, 0, 0))).toBeLessThan(0.00001)
    }
    if (shot === 'tyre') {
      expect(hand(ed, ed.loose!.pivot, 0).y).toBeCloseTo(ed.loose!.radius + 0.043, 5)
    }
  })

  it.each([918, 1740])('keeps the forward tyre clear of the working hand and part at %s', (time) => {
    const worker = time === 918 ? ed : red
    const tool = time === 918 ? spanner : red.pulleys[0]
    for (const portrait of [false, true]) {
      const { eye, target } = frame(time, { portrait })!
      const camera = new T.PerspectiveCamera(portrait ? 63 : 48, portrait ? 0.445 : 1.8, 0.04, 100)
      camera.position.copy(eye)
      camera.lookAt(target)
      camera.updateMatrixWorld(true)
      const part = worker.parts.find((p) => p.rider.visible)!
      const hand = part.arms[1].grip
      const objects: T.Mesh[] = []
      worker.root.traverseVisible((o) => {
        if (o instanceof T.Mesh) objects.push(o)
      })
      // The rim is circular. Test the visible edge independently of spin.
      const point =
        time === 918
          ? spanner.localToWorld(new T.Vector3(-0.068, 0, 0))
          : worker.root.localToWorld(new T.Vector3(0.014, 0.207, -0.458))
      for (const subject of [part.hair, hand, tool]) {
        const p = subject === tool ? point : subject.getWorldPosition(new T.Vector3())
        const screen = p.clone().project(camera)
        expect(Math.max(Math.abs(screen.x), Math.abs(screen.y))).toBeLessThan(0.95)
        const ray = new T.Raycaster(eye, p.clone().sub(eye).normalize())
        const nearest = ray.intersectObjects(objects, false)[0]?.object
        expect(nearest?.uuid).toBe(subject.uuid)
      }
    }
  })

  it('works at the exposed spindle with both hands on the drill and restores the wheel when seeking', () => {
    for (const time of [972, 975, 987.9]) {
      frame(time)
      expect(driver.visible).toBe(true)
      expect(axle.wheel.visible).toBe(false)
      expect(driver.parent).toBe(axle.pivot)
      expect(driver.position.y).toBeLessThan(0.02)
      expect(hand(ed, driver, 0).distanceTo(new T.Vector3(-0.092, 0.195, -0.018))).toBeLessThan(0.00001)
      expect(hand(ed, driver).distanceTo(new T.Vector3(0.048, 0.153, 0.023))).toBeLessThan(0.00001)
    }
    const count = scene.children.length
    for (const time of [988, 918, 1740, 948, 2406, null]) {
      frame(time)
      expect(driver.visible).toBe(false)
      expect(axle.wheel.visible).toBe(true)
      expect(scene.children.length).toBe(count)
    }
  })

  it('releases the rim as the pulley coasts and resets its rotation after seeking', () => {
    const disc = red.pulleys[0]
    frame(1738)
    const first = hand(red, disc)
    const start = disc.quaternion.clone()
    frame(1738.18)
    expect(disc.quaternion.angleTo(start)).toBeGreaterThan(0.15)
    expect(hand(red, disc).distanceTo(first)).toBeLessThan(0.00001)
    frame(1738.82)
    expect(hand(red, disc).z).toBeGreaterThan(first.z + 0.025)
    frame(1737)
    expect(disc.quaternion.angleTo(start)).toBeLessThan(0.00001)
  })

  it('leaves the rack on the gravel in front of a low camera', () => {
    const rack = red.abandoned!
    for (const portrait of [false, true]) {
      const { shot, eye, target } = frame(2000, { portrait })!
      expect(shot).toBe('rack')
      const box = new T.Box3().setFromObject(rack, true)
      const { x, z } = box.getCenter(new T.Vector3())
      expect(Math.abs(box.min.y - ground(red.surface.land, x, -z))).toBeLessThan(0.12)
      // Lying down, it is wider than it is tall, and stays left of the ride.
      expect(box.max.y - box.min.y).toBeLessThan(box.max.z - box.min.z)
      expect(box.containsPoint(eye)).toBe(false)
      expect(x).toBeLessThan(eye.x)
      expect(target.z).toBeLessThan(eye.z)
    }
  })

  it('honours camera modes, reduced motion and repeated seeks without changing scene ownership', () => {
    const desktop = frame(972, { reduceMotion: true })!
    const position = desktop.eye.clone()
    const rotation = chuck.rotation.y
    const phone = frame(980, { reduceMotion: true, portrait: true })!
    expect(position.distanceTo(phone.eye)).toBeGreaterThan(0.1)
    expect(chuck.rotation.y).toBe(rotation)
    frame(978)
    expect(chuck.rotation.y).not.toBe(rotation)
    const original = hand(ed, red.root)
    frame(918)
    expect(frame(972, { camera: 'Driver' })).toBeNull()
    expect(red.parts[0].torso.visible).toBe(false)
    expect(axle.wheel.visible).toBe(true)
    expect(driver.visible || spanner.visible).toBe(false)
    frame(978, { camera: 'Side' })
    expect(hand(ed, red.root).distanceTo(original)).toBeLessThan(0.00001)
    frame(null)
    for (const mower of [red, ed]) {
      const part = mower.parts.find((p) => p.rider.visible)!
      expect(part.rider.parent).toBe(mower.root)
      expect(part.seated.visible).toBe(true)
    }
  })
})
