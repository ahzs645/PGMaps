import './surveyFixtures'
import { describe, it, expect } from 'vitest'
import { Box3, Vector3 } from 'three'
import { powerAssembly } from '@pgmaps/geo-toolkit/calculations/power-assembly'
import { makeSolidModel, disposeModel } from './powerMesh'
import { princeGeorgeLine, mcbrideLine, study } from './transmission'

describe('physical assembly at inspection scale', () => {
  it.each([princeGeorgeLine, mcbrideLine])('builds named components in local metres for $id', (line) => {
    const plan = powerAssembly(line.path, 1, { start: 730 })
    const model = makeSolidModel(plan)
    const bounds = new Box3().setFromObject(model)
    expect(bounds.min.y).toBeCloseTo(-0.45)
    expect(bounds.max.y).toBeCloseTo(line.path[1].height, 0)
    expect(new Set(model.children.map((o) => o.userData.role))).toEqual(new Set(plan.stages))
    expect(model.children.some((o) => o.userData.role === 'conductor')).toBe(false)
    expect(model.children.length).toBeLessThan(12)
    expect(model.userData.sockets).toHaveLength(line.path[1].attachments.length)
    disposeModel(model)
  })
  it('connects the measured ends of a span with one solid mesh per wire band', () => {
    const { path } = princeGeorgeLine
    const plan = powerAssembly(path, 1, { start: study.checks[1].ground, end: study.checks[2].ground })
    const model = makeSolidModel(plan)
    const wires = model.children.filter((m) => m.userData.role === 'conductor')
    expect(wires.map((m) => m.userData.band)).toEqual([0, 1, 2])
    for (const [band, wire] of wires.entries()) {
      const box = new Box3().setFromObject(wire)
      expect(box.containsPoint(new Vector3(...plan.sockets[band].point))).toBe(true)
      expect(box.containsPoint(new Vector3(...plan.sockets[band + 3].point))).toBe(true)
      expect(box.min.y).toBeLessThan(plan.sockets[band + 3].point[1])
    }
    expect(plan.rise).toBeCloseTo(-27.14)
    expect(model.userData.origin).toEqual([...path[1].point, study.checks[1].ground])
    disposeModel(model)
  })
})

it('orients the close-up tower in east, north, up coordinates and leaves both wires attached', async () => {
  const { towerMesh } = await import('./mapTower')
  const { path, lineModel } = princeGeorgeLine
  const { attributes, indices } = towerMesh(path, 1)
  const points = attributes.positions.value
  expect(points.length).toEqual(attributes.normals.value.length)
  expect(points.length).toEqual(attributes.colors.value.length)
  expect(points.every(Number.isFinite)).toBe(true)
  expect(indices.value.every((i) => i < points.length / 3)).toBe(true)
  // The first span runs west. Crossarms run north-south and Z is elevation.
  const extent = (axis: number) => {
    const data = points.filter((_, i) => i % 3 === axis)
    return Math.max(...data) - Math.min(...data)
  }
  expect(extent(1)).toBeGreaterThan(23.9)
  expect(extent(0)).toBeLessThan(4)
  expect(extent(2)).toBeCloseTo(path[1].height + 0.45, 0)
  const beams = lineModel([0, 0, 0], 17, 1, new Map(), true)
  expect(beams.filter((b) => b.index === 1)).toHaveLength(3 * 24)
  expect(beams.filter((b) => b.index === 0)).toHaveLength(beams.filter((b) => b.index === 2).length + 3 * 24)
})
