import { describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { tabletop } from './table'

const pose = (x = 0, y = 0, z = 0) => ({ position: new Vector3(x, y, z), orientation: new Quaternion() })
const hand = (...axes: number[]) => [{ gamepad: { axes } }]

describe('VR tabletop in room metres', () => {
  it('places the pivot at a comfortable height in front of the viewer and lets them walk around it', () => {
    const table = tabletop([720, -130], () => 45, 4000, 90)
    const viewer = pose(0.3, 1.65, 0.2)
    table.update(0, viewer, [])
    const centre = new Vector3(720, 45, -130)
    expect(
      centre
        .clone()
        .applyMatrix4(table.matrix)
        .distanceTo(new Vector3(0.3, 1.07, -0.84)),
    ).toBeLessThan(1e-9)
    const east = centre
      .clone()
      .add(new Vector3(4000, 0, 0))
      .applyMatrix4(table.matrix)
    expect(east.z).toBeCloseTo(-0.84 - 1.35)
    const original = table.matrix.clone()
    const moved = pose(2, 1.65, -1)
    moved.orientation.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
    table.update(30, moved, hand(0.05, 0.16))
    expect(table.matrix.equals(original)).toBe(true)
    table.reset()
    table.update(50, moved, [])
    expect(table.anchor.distanceTo(new Vector3(0.96, 1.07, -1))).toBeLessThan(1e-9)
  })
  it('applies a dead zone, honours both stick layouts, clamps scale and limits jumps after a pause', () => {
    const table = tabletop([0, 0], () => 0, 4000, 0)
    const here = pose()
    const width = () => new Vector3(4000, 0, 0).applyMatrix4(table.matrix).distanceTo(table.anchor)
    table.update(0, here, [])
    table.update(50000, here, hand(0, 0, 1, -1))
    expect(width()).toBeCloseTo(1.35 * Math.exp(0.06))
    expect(table.matrix.elements[2]).toBeGreaterThan(0)
    for (let i = 1; i <= 40; i++) table.update(50000 + i * 50, here, hand(0, -1))
    expect(width()).toBeCloseTo(5.4)
    for (let i = 1; i <= 50; i++) table.update(52000 + i * 50, here, hand(0, 0, 0, 1))
    expect(width()).toBeCloseTo(0.55)
    table.pause()
    table.update(90000, here, hand(0, -1))
    expect(width()).toBeCloseTo(0.55)
  })
  it('aims at the tilted terrain under the inverse board transform and discards misses', () => {
    const table = tabletop([250, -400], ([x]) => x / 20, 4000, 105)
    table.update(0, pose(), [])
    const controller = pose(0.04, -0.12, -0.22)
    const point = new Vector3(425, 425 / 20, -250).applyMatrix4(table.matrix)
    const ray = point.sub(controller.position).normalize()
    controller.orientation.setFromUnitVectors(new Vector3(0, 0, -1), ray)
    const hit = table.aim(controller)!
    expect(hit[0]).toBeCloseTo(425, 0)
    expect(hit[1]).toBeCloseTo(-250, 0)
    expect(table.aim(pose())).toBeNull()
    controller.position.x = 100
    expect(table.aim(controller)).toBeNull()
  })
})
