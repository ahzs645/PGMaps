import * as T from 'three'
import { afterAll, describe, it, expect } from 'vitest'
import { filmNote } from '../core/film'
import { replayAt } from '../core/route'
import { center, isPaved, overlook } from '../core/trail'
import { approachFurniture, approachShot, approachView } from './approach'
import { michaelStyle, onBonnet } from './rider'
import { disposeScene } from './shapes'
import { mower, placeMower } from './vehicle'

const scene = new T.Group()
afterAll(() => disposeScene(scene))

describe('On the edge of Las Vegas', () => {
  it('drives between the fence and the kerbs without inventing a map track', () => {
    const detour = replayAt(2282)
    expect(approachShot(detour, null)).toBe(detour)
    expect(approachShot(detour, 2290)).toBe(detour)
    expect(approachView(2272)).toBe('wheel')
    expect(approachView(2275)).toBe('ridge')
    expect(approachView(2284)).toBe('escort')
    let last = 0
    for (let time = 2277; time < 2290; time += 0.125) {
      const loc = replayAt(time)
      const shot = approachShot(loc, time)
      expect(filmNote(time, loc).held).toBe(true)
      expect(loc.s).toBe(overlook)
      expect(shot.lng).toBe(detour.lng)
      expect(shot.lat).toBe(detour.lat)
      expect(isPaved('vegas', shot.s)).toBe(time >= 2281.65)
      expect(shot.s).toBeGreaterThanOrEqual(last)
      last = shot.s
    }
    const { position } = approachFurniture(scene).geometry.attributes
    let min = Infinity
    for (let i = 0; i < position.count; i++)
      min = Math.min(min, Math.abs(position.getX(i) - center('vegas', -position.getZ(i))))
    expect(min).toBeGreaterThan(3.25)
  })
  it('plants both soles on the actual bonnet at 37:48 and restores the steering pose on seek', () => {
    const red = mower(scene, false)
    const { index, s } = replayAt(2268)
    const style = michaelStyle(index, 2268)
    const pose = () => placeMower(red, 'vegas', s, center('vegas', s), 0, 0, style, false)
    pose()
    const { seated, standing, rider, arms } = red.parts[style]
    const hand = arms[0].grip.position.clone()
    onBonnet(red.parts, 2268)
    expect(standing!.visible).toBe(true)
    expect(seated.visible).toBe(false)
    red.root.updateMatrixWorld(true)
    const lid = red.lid.getObjectByName('Bonnet')!
    for (const side of [-1, 1]) {
      const sole = rider.localToWorld(new T.Vector3(side * 0.205, -0.8885, -0.026))
      const ray = new T.Raycaster(sole.clone().add(new T.Vector3(0, 0.1, 0)), new T.Vector3(0, -1, 0))
      const hit = ray.intersectObject(lid)[0]
      expect(hit.distance).toBeCloseTo(0.1, 2)
    }
    pose()
    expect(seated.visible).toBe(true)
    expect(standing!.visible).toBe(false)
    expect(arms[0].grip.position).toEqual(hand)
  })
})
