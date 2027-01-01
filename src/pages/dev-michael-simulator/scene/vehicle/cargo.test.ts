import * as T from 'three'
import { describe, expect, it } from 'vitest'
import { epilogue, replayAt } from '../../core/route'
import { indexOf } from '../../core/trip'
import { disposeScene } from '../shapes'
import { mower } from '../vehicle'
import { remainingKit } from './cargo'

describe('Gear after the collector breaks', () => {
  it('restores the load after cuts, camp, the credits and backward seeks', () => {
    const scene = new T.Group()
    const red = mower(scene, false)
    const kit = remainingKit(red)
    const mounted = () => [red.provisions!.visible, kit.luggage.visible, kit.sack.visible]
    const parts = red.root.children.length
    for (const [time, expected] of [
      [1992, [true, false, false]],
      [2004, [true, true, false]],
      [2034, [true, false, false]],
      [2088, [true, true, false]],
      [2097, [true, true, true]],
      [2190, [true, false, false]],
      [2268, [true, true, true]],
      [2304, [false, false, false]],
      [2322, [false, false, false]],
      [epilogue.test, [false, false, false]],
      [epilogue.outtake, [true, false, false]],
      [2097, [true, true, true]],
      [1992, [true, false, false]],
    ] as const) {
      const { index, stop, fraction } = replayAt(time)
      kit.update(index, time, time < 1993 || time >= epilogue.outtake, stop.kind === 'camp' && fraction >= 0.96)
      expect(mounted(), String(time)).toEqual(expected)
    }
    kit.update(indexOf('winch'), null, true, false)
    expect(mounted()).toEqual([true, false, false])
    kit.update(indexOf('winch'), null, false, false)
    expect(mounted()).toEqual([true, true, true])
    expect(red.root.children).toHaveLength(parts)
    disposeScene(scene)
  })

  it('mounts the pack above the wheels and clear of the remaining hitch', () => {
    const scene = new T.Group()
    const red = mower(scene, false)
    const kit = remainingKit(red)
    const pack = new T.Box3().setFromObject(kit.luggage, true)
    const sack = new T.Box3().setFromObject(kit.sack, true)
    const rear = red.gear.find((w) => w.rear)!
    // Include full positive suspension travel and the lowest tie-down.
    expect(pack.min.y).toBeGreaterThan(2 * rear.radius + 0.067)
    expect(pack.min.z).toBeGreaterThan(0.65)
    expect(pack.intersectsBox(sack)).toBe(true)
    expect(sack.min.z).toBeGreaterThan(rear.pivot.position.z + rear.radius)
    expect(sack.min.y).toBeGreaterThan(0.58)
    for (const mesh of [kit.luggage, kit.sack, red.provisions!]) {
      expect(mesh.parent).toBe(red.root)
      expect(mesh.material).toBe(red.bin.material)
      expect(mesh.geometry.index!.count % 3).toBe(0)
      const { position, normal, color } = mesh.geometry.attributes
      for (const field of [position, normal, color]) {
        expect(field.count).toEqual(position.count)
        expect(field.array.every(Number.isFinite)).toBe(true)
      }
      const direction = new T.Vector3()
      let greatestError = 0
      for (let i = 0; i < normal.count; i++) {
        const length = direction.fromBufferAttribute(normal, i).length()
        greatestError = Math.max(greatestError, Math.abs(length - 1))
      }
      expect(greatestError).toBeLessThan(0.001)
    }
    disposeScene(scene)
  })
})
