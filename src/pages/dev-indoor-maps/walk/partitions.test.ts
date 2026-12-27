import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { facilityPaths } from '../facilityRoutes'
import type { DrawingFloor } from '../interiorDrawing'
import { readFacilityFloors } from '../roomAreas'
import { withPartitions } from './partitions'
import { topsOf, wallsOf } from './planShapes'

const json = (name: string) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url)).toString())
const levels = readFacilityFloors(json('facility-floors.json'), json('facility-cells.json')).buildings.flatMap(
  ({ floors }) => floors,
) as DrawingFloor[]
const added = new Map(
  levels.map((level) => [level.id, topsOf(withPartitions(level).walls.slice(level.walls.length))] as const),
)

describe('the partitions that the drawings leave out', () => {
  it('are between the offices and their corridor, with the doors open', () => {
    const { inWall } = wallsOf(added.get('14-2')!)
    const office = levels.find(({ id }) => id === '14-2')!
    expect(added.get('14-2')!.length).toBeGreaterThan(100)
    for (let i = 0; i < office.doors.length; i += 18) {
      const [x, , z, u, , v] = office.doors.slice(i, i + 6)
      for (const t of [0.1, 0.5, 0.9]) expect(inWall(x + (u - x) * t, z + (v - z) * t)).toBe(false)
    }
  })
  it('are on no way that directions take', () => {
    for (const { level, points } of facilityPaths()) {
      const { inWall } = wallsOf(added.get(level)!)
      points.slice(1).forEach(([x, z], i) => {
        const [a, b] = points[i]
        const count = Math.ceil(Math.hypot(x - a, z - b) / 0.05)
        const hit = Array.from({ length: count }, (_, k) => [a + ((x - a) * k) / count, b + ((z - b) * k) / count])
        expect(
          hit.filter(([p, q]) => inWall(p, q)).map((at) => at.map((v) => v.toFixed(1)).join()),
          level,
        ).toEqual([])
      })
    }
  })
  it('are not on the running track', () => {
    for (const shape of added.get('14-3')!) for (const [x, , z] of shape) expect(x > 30 && x < 45 && z < 0).toBe(false)
  })
})
