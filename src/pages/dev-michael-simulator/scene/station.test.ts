import * as T from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import { locate } from '../core/route'
import { center, forecourts, ground, roadWidth } from '../core/trail'
import { indexOf } from '../core/trip'
import { landmarks } from './landmarks'
import { disposeScene } from './shapes'
import { epilogueGarage } from './station'

const root = new T.Group()
afterEach(() => disposeScene(root))

function bakedMesh(name: string) {
  const obj = root.getObjectByName(name)
  if (!(obj instanceof T.Mesh)) throw Error('Missing ' + name)
  const geo: T.BufferGeometry = obj.geometry
  expect(obj.material.vertexColors).toBe(true)
  expect(obj.material.map).toBeNull()
  expect(geo.index?.count).toBeGreaterThan(0)
  const { position, normal, color } = geo.attributes
  for (const attribute of [position, normal, color]) {
    expect(attribute.count).toBe(position.count)
    expect(attribute.array.every(Number.isFinite)).toBe(true)
  }
  const n = new T.Vector3()
  let worstNormal = 0
  for (let i = 0; i < normal.count; i++)
    worstNormal = Math.max(worstNormal, Math.abs(n.fromBufferAttribute(normal, i).length() - 1))
  expect(worstNormal).toBeLessThan(1e-5)
  obj.updateWorldMatrix(true, false)
  return obj
}

describe('Rental and service stops', () => {
  it.each(['minden', 'rejoin', 'carson', 'chain'] as const)(
    'keeps the %s set on a level paved shoulder and clear of the drive',
    (id) => {
      const { stage, stop, s } = locate(indexOf(id))
      const { land } = stage
      landmarks(root, stage, null)
      const set = bakedMesh(stop.feature!)
      const paved = forecourts(stage)
      expect(paved(s, 0)).toBe(1)
      expect(paved(s, 2.3)).toBe(1)
      const p = new T.Vector3()
      const { position } = set.geometry.attributes
      let clearance = Infinity,
        highestGround = -Infinity
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i).applyMatrix4(set.matrixWorld)
        clearance = Math.min(clearance, center(land, -p.z) - p.x - roadWidth(land))
        highestGround = Math.max(highestGround, ground(land, p.x, -p.z))
      }
      expect(clearance).toBeGreaterThan(0.4)
      expect(highestGround).toBeLessThan(set.position.y + 0.11)
      // The forecourt at both truck stops has the high sign on the left
      // and sheltered dispensers to the right, seen from local +Z.
      if (stop.feature === 'city') {
        const front = (x: number, y: number) =>
          new T.Raycaster(
            set.localToWorld(new T.Vector3(x, y, 8)),
            new T.Vector3(0, 0, -1).applyQuaternion(set.quaternion),
          )
        expect(front(-7, 5.925).intersectObject(set)[0].distance).toBeLessThan(5.5)
        expect(front(2.445, 4.33).intersectObject(set)[0].distance).toBeLessThan(5)
        expect(front(-2.474, 1.38).intersectObject(set)[0].distance).toBeLessThan(7.2)
      }
    },
  )

  it('keeps the mower on concrete in front of a real opening into the garage', () => {
    const garage = epilogueGarage(root)
    expect(garage.parent).toBe(root)
    expect(garage.workerShade.geometry).toBe(garage.contactShade.geometry)
    expect(garage.contactShade).toBe(bakedMesh('Apron shadow'))
    const bay = bakedMesh('Open bay and parts bench')
    const depth = (x: number, y: number) =>
      new T.Raycaster(new T.Vector3(x, y, 3), new T.Vector3(0, 0, -1)).intersectObject(bay)[0]?.point.z
    expect(depth(0, 1.43)).toBeLessThan(-3)
    expect(depth(3, 1.43)).toBeGreaterThan(-1.3)
    expect(depth(0, 2.98)).toBeGreaterThan(-1.3)
    for (const x of [-0.77, 0, 0.77])
      for (const z of [-0.77, 0, 0.77]) {
        const down = new T.Raycaster(new T.Vector3(x, 2, z), new T.Vector3(0, -1, 0))
        expect(down.intersectObject(bay)[0].point.y).toBeCloseTo(0, 1)
      }
  })
})
