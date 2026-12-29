import * as T from 'three'
import { afterAll, describe, expect, it } from 'vitest'
import { epilogue, replayAt } from '../core/route'
import { center } from '../core/trail'
import { garageAction } from './garage'
import { michaelStyle } from './rider'
import { disposeScene } from './shapes'
import { epilogueGarage } from './station'
import { mower, placeMower, updateMechanics } from './vehicle'

const scene = new T.Group()
const bay = epilogueGarage(scene)
const red = mower(scene, false)
const rider = red.parts[2]

function frame(time: number, reduced = false, portrait = false) {
  const {
    index,
    s,
    stage: { land },
  } = replayAt(time)
  placeMower(red, land, s, center(land, s), 0, 0, michaelStyle(index, time), false)
  const driving = time >= epilogue.test
  red.bin.visible = false
  updateMechanics(red, {
    gear: driving ? 'D' : 'N',
    ignition: driving,
    service: time >= 2422 && time < 2436,
    detached: false,
    grime: 0,
  })
  const view = garageAction(red, bay, time, reduced, portrait)
  scene.updateMatrixWorld(true)
  return view
}

afterAll(() => disposeScene(scene))

describe('Closing garage inspection', () => {
  it.each([
    [2388, 'overhead'],
    [2391.5, 'overhead'],
    [2394, 'overhead'],
    [2406, 'under'],
    [2416, 'aside'],
    [2424, 'engine'],
    [2430, 'hub'],
    [2442, 'hood'],
    [2448, 'roll'],
  ] as const)('keeps both hands and the active stance connected at %s', (time, shot) => {
    expect(frame(time).shot).toBe(shot)
    expect(rider.rider.visible).toBe(true)
    expect(rider.seated.visible).toBe(shot === 'roll')
    expect(bay.workerShade.visible).toBe(shot !== 'roll')
    if (bay.workerShade.visible) {
      const foot = bay.worldToLocal(rider.rider.getWorldPosition(new T.Vector3()))
      foot.y = 0
      expect(foot.distanceTo(bay.workerShade.position)).toBeLessThan(0.09)
    }
    expect(rider.kneeling?.visible).toBe(shot === 'hub')
    expect(rider.standing?.visible).toBe(shot !== 'roll' && shot !== 'hub')
    for (const { upper, lower, grip } of rider.arms) {
      expect(upper.position.distanceTo(lower.position)).toBeCloseTo(0.304, 6)
      expect(lower.position.distanceTo(grip.position)).toBeCloseTo(0.337, 6)
      const hand = red.root.worldToLocal(grip.getWorldPosition(new T.Vector3()))
      if (time === 2388 || time === 2406) {
        expect(hand.y).toBeCloseTo(0.284, 1)
        expect(hand.x).toBeCloseTo(-0.306, 1)
      }
      if (shot === 'hub') {
        const rear = red.gear.find((axle) => axle.side < 0 && axle.rear)!
        expect(hand.distanceTo(rear.pivot.position)).toBeLessThan(rear.radius)
        expect(hand.x).toBeLessThan(rear.pivot.position.x - rear.width / 2)
      }
    }
    const bounds = new T.Box3()
    rider.rider.traverseVisible((object) => {
      if (object instanceof T.Mesh) {
        const vertices = object.geometry.attributes.position
        const p = new T.Vector3()
        for (let i = 0; i < vertices.count; i++)
          bounds.expandByPoint(p.fromBufferAttribute(vertices, i).applyMatrix4(object.matrixWorld))
      }
    })
    if (time < 2422) expect(bounds.max.y - bay.position.y).toBeLessThan(0.63)
    if (time < epilogue.test) expect(Math.abs(bounds.min.y - bay.position.y)).toBeLessThan(0.014)
  })

  it('allows motion reduction and portrait framing without changing inspection contacts', () => {
    const desk = frame(2427, true, false)
    const hand = rider.arms[0].grip.matrixWorld.clone()
    const phone = frame(2432, true, true)
    expect(phone.radius).toBeGreaterThan(desk.radius)
    expect(rider.arms[0].grip.matrixWorld.equals(hand)).toBe(true)
    frame(2432, false, true)
    expect(rider.arms[0].grip.matrixWorld.equals(hand)).toBe(false)
  })

  it('moves the tyres and contact patch together on the concrete and restores them after a seek', () => {
    const views = [2446, 2452, 2458, 2431, 2452]
    const positions = views.map((time) => {
      frame(time)
      const pos = bay.worldToLocal(red.root.position.clone())
      expect(pos.distanceTo(bay.contactShade.position)).toBeLessThan(0.00001)
      for (const { radius, wheel } of red.gear) {
        expect(wheel.rotation.x * radius).toBeCloseTo(-pos.x, 6)
        const floor = new T.Box3().setFromObject(wheel, true).min.y
        expect(floor).toBeCloseTo(bay.position.y, 2)
      }
      return pos.x
    })
    expect(positions[2] - positions[0]).toBeGreaterThan(4)
    expect(positions[4]).toBeCloseTo(positions[1], 6)
    expect(positions[3]).toBeCloseTo(0, 6)
  })
})
