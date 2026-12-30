import * as T from 'three'
import { describe, expect, it } from 'vitest'
import { locate, stages } from '../../core/route'
import { center, ground } from '../../core/trail'
import { indexOf, type Landscape } from '../../core/trip'
import { kneelAtCamp, michaelStyle, wheelRadius } from '../rider'
import { disposeScene } from '../shapes'
import { corridor } from '../terrain/corridor'
import { inspectWheel, mower, placeMower, repairMower, updateMechanics } from '../vehicle'

function clearance(mesh: T.Mesh, land: Landscape, height?: (x: number, s: number) => number) {
  mesh.updateWorldMatrix(true, false)
  const vertex = new T.Vector3()
  const { position } = mesh.geometry.attributes
  let lowest = Infinity
  for (let i = 0; i < position.count; i++) {
    vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
    const y = height ? height(vertex.x, -vertex.z) : ground(land, vertex.x, -vertex.z)
    lowest = Math.min(lowest, vertex.y - y)
  }
  return lowest
}

describe('Riding mower articulation', () => {
  it.each([false, true])('keeps the front wheels and both hands on their steering axes for ed=%s', (ed) => {
    const scene = new T.Group()
    const m = mower(scene, ed)
    const front = m.gear.filter((wheel) => !wheel.rear)
    const rear = m.gear.find((wheel) => wheel.rear)!
    expect(rear.pivot.position.z - front[0].pivot.position.z).toBeCloseTo(ed ? 1.13 : 1.135, 4)
    expect((front[0].radius * 2) / 0.0254).toBeCloseTo(ed ? 15 : 13)
    for (const [style, part] of m.parts.entries()) {
      for (const steer of [-1, 0, 1]) {
        placeMower(m, 'canyon', 96, -1, steer, 0.01, style, true)
        expect(part.torso.visible).toBe(false)
        for (const { grip, side, upper, lower } of part.arms) {
          const local = m.wheel.worldToLocal(grip.getWorldPosition(new T.Vector3()))
          expect(local.z).toBeCloseTo(0, 6)
          expect(local.length()).toBeCloseTo(wheelRadius, 6)
          expect(Math.sign(local.x)).toBe(side)
          expect(upper.position.distanceTo(lower.position)).toBeCloseTo(0.304, 6)
          expect(lower.position.distanceTo(grip.position)).toBeCloseTo(0.337, 6)
        }
        // The raised ribs on both footboards stop at 359.5 mm.
        part.seated.geometry.computeBoundingBox()
        const sole = part.seated.geometry.boundingBox!.min.y + part.rider.position.y
        expect(Math.abs(sole - 0.3595)).toBeLessThan(0.002)
        if (steer) {
          const inner = front.find((wheel) => wheel.side === steer)!
          const outer = front.find((wheel) => wheel.side !== steer)!
          expect(Math.abs(inner.pivot.rotation.y)).toBeGreaterThan(Math.abs(outer.pivot.rotation.y))
        }
      }
    }
    disposeScene(scene)
  })

  it('follows the visible track at the summit edge and through the winch ruts', () => {
    for (const [land, samples] of [
      [
        'pass',
        [
          [20.14, 0, 0],
          [141.1, 0.47, 0.66],
        ],
      ],
      [
        'summit',
        [
          [452.05, 5.6, 0.96],
          [524.19, -1.08, 0.13],
        ],
      ],
    ] as const) {
      const scene = new T.Group()
      const stage = stages.find((stage) => stage.land === land)!
      const contacts = { red: new T.Vector4(), ed: new T.Vector4() }
      corridor(scene, stage, contacts, new T.DataTexture())
      for (const [s, offset, steer] of samples) {
        const m = mower(scene, offset < 0)
        m.surface.height = scene.getObjectByName('Dirt and tyre tracks')!.userData.height
        expect(m.surface.height).toBeTypeOf('function')
        placeMower(m, land, s, center(land, s) + offset, steer, 0.018 * Math.sin(s), 0, false)
        for (const { wheel } of m.gear) {
          const gap = clearance(wheel, land, m.surface.height)
          expect(gap).toBeGreaterThan(-0.018)
          expect(gap).toBeLessThan(0.004)
        }
      }
      disposeScene(scene)
    }
  })

  it('rests the loose wheel and discarded collector on the uneven road using the same meshes', () => {
    const scene = new T.Group()
    const red = mower(scene, false)
    const ed = mower(scene, true)
    const {
      s,
      stage: { land },
    } = locate(indexOf('wheel'))
    const parked = { gear: 'N', ignition: false, service: false, detached: false, grime: 0 } as const
    placeMower(ed, land, s, center(land, s) - 1.08, 0, 0, 0, false)
    const tyre = ed.loose!.wheel
    expect(ed.loose!.rear).toBe(false)
    expect(ed.loose!.side).toBe(1)
    updateMechanics(ed, { ...parked, broken: true })
    expect(clearance(tyre, land)).toBeCloseTo(0, 5)
    for (const { wheel } of ed.gear) expect(Math.abs(clearance(wheel, land))).toBeLessThan(0.012)
    updateMechanics(ed, { ...parked, service: true })
    expect(tyre.position.length()).toBe(0)
    expect(ed.lid.rotation.x).toBeLessThan(-1)
    expect(ed.engine.visible).toBe(true)
    updateMechanics(red, { ...parked, detached: true })
    expect(red.abandoned!.geometry).toBe(red.bin.geometry)
    expect(clearance(red.abandoned!, locate(indexOf('rack')).stage.land)).toBeCloseTo(0, 5)
    disposeScene(scene)
  })

  it('keeps hands on the lifted tyre and returns both people to their seats after a repair', () => {
    const scene = new T.Group()
    const red = mower(scene, false)
    const ed = mower(scene, true)
    const {
      s,
      stage: { land },
    } = locate(indexOf('wheel'))
    const es = s + 2.76
    const parked = { gear: 'N', ignition: false, service: false, detached: false, grime: 0 } as const
    const tyre = ed.loose!.wheel
    const active = (m: typeof red) => m.parts.filter((part) => part.rider.visible)
    for (const lift of [0, 0.3, 0.65, 1, 1, 0]) {
      placeMower(red, land, s, center(land, s), 0, 0, 0, false)
      placeMower(ed, land, es, center(land, es) - 1.08, Math.sin(es * 0.076) * 0.157, 0, 0, false)
      updateMechanics(ed, { ...parked, broken: true })
      inspectWheel(red, ed, lift * 2, lift)
      expect(clearance(tyre, land)).toBeCloseTo(0, 5)
      for (const m of [red, ed]) {
        expect(active(m)).toHaveLength(1)
        const [part] = active(m)
        expect(part.seated.visible).toBe(false)
        const legs = m === red ? part.kneeling : part.standing
        expect(legs?.visible).toBe(true)
        expect(Math.abs(clearance(legs!, land))).toBeLessThan(0.016)
        for (const { upper, lower, grip } of part.arms) {
          expect(upper.position.distanceTo(lower.position)).toBeCloseTo(0.304, 6)
          expect(lower.position.distanceTo(grip.position)).toBeCloseTo(0.337, 6)
          if (m === red) {
            const hand = tyre.worldToLocal(grip.getWorldPosition(new T.Vector3()))
            expect(Math.abs(hand.x)).toBeLessThan(ed.loose!.width / 2)
            expect(Math.hypot(hand.y, hand.z)).toBeCloseTo(ed.loose!.radius, 1)
          }
        }
      }
    }
    for (const m of [red, ed]) {
      placeMower(m, land, s + 12, center(land, s + 12), 0, 0, 0, false)
      updateMechanics(m, parked)
      expect(active(m)).toHaveLength(1)
      expect(active(m)[0].seated.visible).toBe(true)
    }
    expect(tyre.position.length()).toBe(0)
    const camp = new T.Group()
    camp.position.set(-3, 1.91, -s)
    kneelAtCamp(red.parts, camp, 4, 1.25)
    const [cook] = active(red)
    expect(cook.kneeling?.visible).toBe(true)
    expect(cook.rider.getWorldPosition(new T.Vector3()).y).toBeCloseTo(camp.position.y + 0.31, 5)
    disposeScene(scene)
  })

  it('works on the correct component and restores the drive pulleys after a stop', () => {
    const scene = new T.Group()
    const red = mower(scene, false)
    const parked = { gear: 'N', ignition: false, service: false, detached: false, grime: 0 } as const
    expect(red.pulleys[0].geometry).toBe(red.pulleys[1].geometry)
    for (const [id, filmTime, view] of [
      ['fuse', 421, 'hood'],
      ['fuel', 1560, 'hood'],
      ['mud', 372, 'rear'],
      ['bolt', 1602, 'rear'],
      ['rack', 1962, 'rear'],
      ['pulley', 1692, 'ground'],
      ['spacer', 1782, 'ground'],
      ['second', 2142, 'ground'],
      ['second', 2154, 'hood'],
    ] as const) {
      const {
        index,
        s,
        stage: { land },
      } = locate(indexOf(id))
      for (const replay of [null, filmTime]) {
        const style = michaelStyle(index, replay)
        const part = red.parts[style]
        const work = id === 'second' && replay === null ? 'ground' : view
        placeMower(red, land, s, center(land, s), 0, 0, style, false)
        updateMechanics(red, { ...parked, service: work === 'hood' })
        red.bin.rotation.x = work === 'rear' && replay ? 0.29 : 0
        expect(repairMower(red, id, replay ?? 0, replay)).toBe(work)
        expect(part.seated.visible).toBe(false)
        const legs = work === 'hood' ? part.standing : part.kneeling
        expect(legs?.visible).toBe(true)
        expect(Math.abs(clearance(legs!, land))).toBeLessThan(0.022)
        for (const { upper, lower, grip, side } of part.arms) {
          expect(upper.position.distanceTo(lower.position)).toBeCloseTo(0.304, 6)
          expect(lower.position.distanceTo(grip.position)).toBeCloseTo(0.337, 6)
          const hand = grip.getWorldPosition(new T.Vector3())
          if (work === 'ground') {
            const disc = red.pulleys[id === 'second' ? 1 : 0]
            expect(disc.worldToLocal(hand).x).toBeCloseTo(side * 0.094, 5)
          } else if (work === 'rear') {
            expect(red.bin.worldToLocal(hand).x).toBeCloseTo(-0.536, 4)
          } else {
            red.engine.worldToLocal(hand)
            expect(hand.y).toBeGreaterThan(0.81)
            expect(hand.z).toBeLessThan(-0.29)
          }
        }
        placeMower(red, land, s + 2, center(land, s + 2), 0, 0, style, false)
        updateMechanics(red, parked)
        expect(part.seated.visible).toBe(true)
        expect(legs?.visible).toBe(false)
        for (const disc of red.pulleys) expect(disc.position.x).toBe(0)
      }
    }
    expect(repairMower(red, 'bolt', 0, 1614)).toBeUndefined()
    red.bin.visible = false
    expect(repairMower(red, 'rack', 0, 1995)).toBeUndefined()
    disposeScene(scene)
  })
})
