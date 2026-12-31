import * as T from 'three'
import { afterAll, describe, expect, it } from 'vitest'
import { replayAt } from '../core/route'
import { center, ground } from '../core/trail'
import { approachShot } from './approach'
import { createCameos } from './cameos'
import { disposeScene } from './shapes'

const { root, update } = createCameos()
afterAll(() => disposeScene(root))

describe('Vehicles in the replay', () => {
  it('can seek out of order without adding geometry to the live scene', () => {
    const ids: number[] = []
    root.traverse((obj) => ids.push(obj.id))
    for (const [t, expected] of [
      [2286, 'security'],
      [2290, null],
      [2280, null],
      [2166, 'linus'],
      [2172, null],
      [2178, 'linus'],
      [2184, null],
      [2112, null],
      [1368, 'farewell'],
      [1372, null],
      [1356, null],
    ] as const) {
      expect(update(approachShot(replayAt(t), t), t)).toBe(expected)
      expect(root.children.filter((child) => child.visible)).toHaveLength(expected ? 1 : 0)
    }
    const after: number[] = []
    root.traverse((obj) => after.push(obj.id))
    expect(after).toEqual(ids)
  })

  it('stands the guard beside the parked car and drives off without them', () => {
    const guard = root.getObjectByName('Guard')!
    const at = (t: number) => {
      update(approachShot(replayAt(t), t), t)
      return guard.visible
    }
    expect(at(2283)).toBe(true)
    root.updateMatrixWorld(true)
    const foot = guard.getWorldPosition(new T.Vector3())
    const { stage } = approachShot(replayAt(2283), 2283)
    expect(Math.abs(foot.y - ground(stage.land, foot.x, -foot.z))).toBeLessThan(0.08)
    expect(at(2287)).toBe(false)
  })

  it('seats four tyres on the terrain, clears the mowers and hides each cutaway during play', () => {
    for (const time of [1368, 2166, 2178, 2282, 2286, 2289.95]) {
      const loc = approachShot(replayAt(time), time)
      const {
        s,
        stage: { land },
      } = loc
      const kind = update(loc, time)
      const body = root.children.find((child) => child.visible)!
      root.updateMatrixWorld(true)
      const pos = new T.Vector3(center(land, s), ground(land, center(land, s), s), -s)
      const box = new T.Box3().setFromObject(body, true)
      expect(box.distanceToPoint(pos)).toBeGreaterThan(3)
      const axle = kind === 'farewell' ? 1.91 : 1.4
      for (const x of [-0.856, 0.856])
        for (const z of [-axle, axle]) {
          const foot = body.localToWorld(new T.Vector3(x, 0, z))
          expect(Math.abs(foot.y - ground(land, foot.x, -foot.z))).toBeLessThan(0.024)
        }
      if (kind === 'linus') {
        const lights = body.getObjectByName('Headlights')
        expect(lights).toBeInstanceOf(T.Mesh)
        expect((lights as T.Mesh).material).toBeInstanceOf(T.MeshBasicMaterial)
        expect(lights!.getWorldDirection(new T.Vector3()).z).toBeLessThan(-0.95)
      }
      expect(update(loc, null)).toBeNull()
      expect(body.visible).toBe(false)
    }
  })
})
