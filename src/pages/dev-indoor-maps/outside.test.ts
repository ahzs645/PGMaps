import { readFileSync } from 'node:fs'
import { gunzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import { materials } from './buildingMaterials'
import grid from './campus-ground.json'
import { readPaving } from './groundGradeBuild'
import { gradeGrid } from './groundLimits'
import { venueFrame } from './mapFloors'
import {
  emptyShell,
  fromPlan,
  outsideFaces,
  plainLooks,
  toPlan,
  triangles,
  withOutside,
  type OutsideGroup,
} from './outside'
import { inSeason, outsideGroups, outsideOf, seasonalGroups } from './outsideGroups'

const group = (more: Partial<OutsideGroup>): OutsideGroup => ({
  id: 'test',
  name: 'Test',
  building: '02',
  on: 'site',
  origin: [10, 20],
  along: [0.6, 0.8],
  parts: [],
  ...more,
})
const common = { what: 'Test', look: 'wall', material: 'concrete', source: 'Made up.', sure: 'high' } as const
const square = [
  [0, 0],
  [4, 0],
  [4, 3],
  [0, 3],
]
const block = { ...common, shape: 'block' as const, ring: square, from: -2, to: 5 }
const shell = (parts: OutsideGroup['parts'], look: 'simple' | 'real' = 'simple') =>
  withOutside(emptyShell(), [group({ parts })], look)
const areaOf = (ring: number[][], three: number[]) => {
  const [a, b, c] = three.map((k) => ring[k])
  return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2
}

describe('the outside of the buildings', () => {
  it('goes to the plan and back, with u to the left of t seen from above', () => {
    const own = group({})
    expect(fromPlan(own, toPlan(own, [3, -7]))).toEqual([expect.closeTo(3), expect.closeTo(-7)])
    // Up the plan is away from z, and that is on the left of somebody who faces x.
    expect(toPlan({ origin: [0, 0], along: [1, 0] }, [0, 1])).toEqual([0, -1])
  })

  it('cuts a ring with a notch into triangles that cover it once', () => {
    const notch = [
      [0, 0],
      [6, 0],
      [6, 4],
      [4, 4],
      [4, 1],
      [2, 1],
      [2, 4],
      [0, 4],
    ]
    for (const ring of [notch, [...notch].reverse()])
      expect(triangles(ring).reduce((sum, three) => sum + areaOf(ring, three), 0)).toBeCloseTo(18)
  })

  it('leaves the fine detail to the real materials', () => {
    const parts = [block, { ...block, only: 'real' as const }]
    expect(shell(parts, 'real').indices.length).toBe(2 * shell(parts).indices.length)
  })

  it('lets the ground cover only what stands on it', () => {
    const own = shell([block, { ...block, ground: true }])
    expect(own.common).toBe(own.indices.length / 2)
    expect(own.solidEnd).toBe(own.indices.length)
  })

  it('takes out what is inside a cut, and nothing else', () => {
    const before = shell([block])
    const area = [
      [2, -1],
      [9, -1],
      [9, 9],
      [2, 9],
    ]
    const after = withOutside(before, [group({ cuts: [{ what: 'Half', area, from: 4 }] })], 'simple')
    const at = [...after.indices].map((k) => {
      const [t] = fromPlan(group({}), [after.positions[3 * k], after.positions[3 * k + 2]])
      return [t, after.positions[3 * k + 1]]
    })
    expect(at.some(([t, h]) => t > 2.01 && h > 4.01)).toBe(false)
    expect(at.some(([t, h]) => t > 3.9 && h > 3.9)).toBe(true)
    expect(at.some(([t, h]) => t < 0.1 && h > 4.9)).toBe(true)
  })

  it('has panes that stand off the outside of their wall', () => {
    const [pane] = outsideFaces(
      {
        ...common,
        shape: 'panes',
        line: [
          [0, 0],
          [4, 0],
        ],
        panes: [[1, 2, 0, 1]],
      },
      'simple',
    )
    expect(pane.corners[0]).toEqual([1, expect.closeTo(-0.05), 0])
  })

  it('lays the courses of a wall level on every side of a box, not along its longest edge', () => {
    const post = outsideFaces({ ...common, shape: 'box', boxes: [[0, 1, 0, 0.5, 2, 9]] }, 'real')
    expect(post).toHaveLength(6)
    // A place is across and up. On a side, up is the height itself.
    for (const { corners, place } of post)
      if (new Set(corners.map(([, , h]) => h)).size > 1)
        expect(place.map(([, up]) => up)).toEqual(corners.map((c) => c[2]))
  })

  it('has rocks of the size asked for, with fewer faces on the simple map', () => {
    const rocks = { ...common, shape: 'rocks' as const, rocks: [[3, 4, 1, 2, 1, 0.8, 0]] }
    const faces = outsideFaces(rocks, 'real')
    expect([faces.length, outsideFaces(rocks, 'simple').length]).toEqual([110, 42])
    const ends = [0, 1, 2].map((k) => {
      const at = faces.flatMap(({ corners }) => corners.map((corner) => corner[k]))
      return [Math.min(...at), Math.max(...at)]
    })
    for (const [k, [low, high]] of [
      [2, 4],
      [3.5, 4.5],
      [1, 1.8],
    ].entries()) {
      expect(ends[k][0]).toBeCloseTo(low, 1)
      expect(ends[k][1]).toBeCloseTo(high, 1)
    }
  })

  it('has what is only out for part of the year apart from what stands all year', () => {
    expect(seasonalGroups.map(({ id }) => id)).toContain('library-flower-baskets')
    const always = (['main', '11', '14', 'site'] as const).flatMap((on) => outsideOf(on))
    expect(always.filter(({ months }) => months)).toEqual([])
    for (const { cuts, on } of seasonalGroups) expect([cuts, on]).toEqual([undefined, 'site'])
    expect([5, 6, 10, 11, undefined].map((month) => inSeason([6, 10], month))).toEqual([
      false,
      true,
      true,
      false,
      false,
    ])
    expect([10, 11, 1, 3, 4].map((month) => inSeason([11, 3], month))).toEqual([false, true, true, true, false])
  })

  it('names only looks and materials that there are, and says where each thing comes from', () => {
    const ids = outsideGroups.map(({ id }) => id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const { id, along, parts, cuts = [] } of outsideGroups) {
      expect(Math.hypot(...along), id).toBeCloseTo(1, 3)
      for (const part of parts) {
        const own = [
          part,
          ...('roof' in part && part.roof ? [part.roof] : []),
          ...('bars' in part && typeof part.bars === 'object' ? [part.bars] : []),
        ]
        for (const { look, material } of part.shape === 'sign' ? Object.values(part.paints) : own) {
          expect(plainLooks, `${id}: ${part.what}`).toHaveProperty(look)
          expect(materials, `${id}: ${part.what}`).toHaveProperty(material)
        }
        expect(part.source, `${id}: ${part.what}`).toBeTruthy()
        // Panes follow one straight wall. A bent one takes a part for each piece.
        if (part.shape === 'panes') expect(part.line, `${id}: ${part.what}`).toHaveLength(2)
        for (const { corners } of outsideFaces(part, part.only ?? 'real'))
          expect(corners.flat().every(Number.isFinite), `${id}: ${part.what}`).toBe(true)
      }
      for (const { area, what } of cuts) expect(area.length, `${id}: ${what}`).toBeGreaterThan(2)
    }
  })
})

describe('what photographs show of single buildings', () => {
  const partsOf = (id: string) => outsideGroups.find((one) => one.id === id)!.parts

  it('gives Facilities Management fine blue-grey ribs, and near black only to its trims', () => {
    const walls = partsOf('facilities-management').filter(({ what }) => /^Building(, over the porch)?$/.test(what))
    expect(walls.map(({ material }) => material)).toEqual(['slate-ribbed', 'slate-ribbed'])
    expect(materials['slate-ribbed'].size![0]).toBeLessThan(0.1)
  })

  it('stands a solid box, not an open frame, on the south stair tower of Building 10, over a glass corner', () => {
    const tower = partsOf('learning-east').filter(({ what }) => what.includes('south stair tower'))
    expect(tower.some(({ what }) => what.includes('frame'))).toBe(false)
    expect(tower.find(({ what }) => what.startsWith('White box'))).toMatchObject({ shape: 'block', to: 22.85 })
    const glass = tower.filter(({ what }) => what.startsWith('Glass corner'))
    expect(glass.map((part) => part.shape === 'panes' && part.panes[0].slice(2))).toEqual(Array(3).fill([3.07, 17.2]))
  })

  it('stands the fuel pump and its screens on the gravel by the Power Plant', () => {
    const { west, north, step, columns } = gradeGrid
    const paving = readPaving(gunzipSync(readFileSync(new URL('./campus-paved.bin', import.meta.url))))
    const group = outsideGroups.find(({ id }) => id === 'power-plant-pump')!
    const ground = (t: number, u: number) => {
      const [lng, lat] = venueFrame('main', fitCampus(original)).at(...toPlan(group, [t, u]))
      return paving[Math.floor((north - lat) / step[1]) * columns + Math.floor((lng - west) / step[0])] - grid.floor1
    }
    for (const t of [0, 3.1, 6.2, 9.3]) expect(Math.abs(ground(t, 0) + 2.4 - 8.62)).toBeLessThan(0.2)
    const cabinet = partsOf('power-plant-pump').find(({ what }) => what === 'Fuel pump, pale cabinet')!
    if (cabinet.shape !== 'box') throw Error('The cabinet is a box.')
    const [from, to, back, front, , top] = cabinet.boxes[0]
    expect(Math.abs(top - ground((from + to) / 2, (back + front) / 2) - 1.95)).toBeLessThan(0.2)
  })
})
