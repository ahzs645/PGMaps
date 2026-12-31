import { describe, expect, it } from 'vitest'
import { InstancedMesh, Matrix4, Vector3 } from 'three'
import { corridorJson } from '../testing/corridorFile'
import { checkedGrid, mines, sampleAt, type Mine } from './catalogue'
import { haulFleet } from './haulFleet'
import { cycle, haulRoutes, LOADING, TIPPING, truckAt, trucksOn } from './haulRoutes'
import { readDisplay, type SiteMap } from './landmarks'

const site = (id: Mine) => ({
  grid: checkedGrid(id, corridorJson(`tabletop/grids/${id}.json`)),
  map: corridorJson(`tabletop/grids/map-${id}.json`) as SiteMap,
})

describe('haul trucks', () => {
  it.each(Object.keys(mines) as Mine[])('%s has a drivable way out for every route', (id) => {
    const { grid, map } = site(id)
    const routes = haulRoutes(grid, map)
    expect(routes).toHaveLength(3)
    expect(haulRoutes(grid, map)).toBe(routes)
    for (const route of routes) {
      const grades = route.z.slice(1).map((z, i) => Math.abs(z - route.z[i]) / route.gap)
      grades.sort((a, b) => a - b)
      // A real haul road climbs at 8 to 10%. The grid's cells are wider than a ramp, so its edges show as short steps.
      expect(grades[Math.floor(grades.length / 2)]).toBeLessThan(0.1)
      expect(grades[Math.floor(grades.length * 0.9)]).toBeLessThan(0.2)
      expect(route.x.every((x, i) => sampleAt(grid, [x, route.y[i]]) !== null)).toBe(true)
      expect(trucksOn(route)).toBeGreaterThanOrEqual(2)
    }
  })

  it('loads, goes out full, tips, and comes back empty', () => {
    const { grid, map } = site('milligan')
    const route = haulRoutes(grid, map)[0]
    const last = route.x.length - 1
    const out = route.away[last]
    expect(truckAt(route, 0)).toMatchObject({ at: 0, load: 0 })
    expect(truckAt(route, LOADING + out / 2)).toMatchObject({ way: 1, load: 1, tip: 0 })
    expect(truckAt(route, LOADING + out + TIPPING * 0.65)).toMatchObject({ at: last, way: -1, tip: 1 })
    expect(truckAt(route, LOADING + out + TIPPING + 5)).toMatchObject({ way: -1, load: 0, tip: 0 })
    expect(truckAt(route, cycle(route))).toEqual(truckAt(route, 0))
  })

  it('stands every truck on the model and none in it', () => {
    const { grid, map } = site('fording')
    const fleet = haulFleet(grid, map, 1.5)
    fleet.show(40, 3)
    const chassis = fleet.root.children[0] as InstancedMesh
    const matrix = new Matrix4()
    const at = new Vector3()
    expect(fleet.count).toBeGreaterThan(5)
    for (let i = 0; i < fleet.count; i++) {
      chassis.getMatrixAt(i, matrix)
      at.setFromMatrixPosition(matrix)
      expect([at.x, at.y, at.z].every(Number.isFinite)).toBe(true)
      expect(at.y).toBeGreaterThan(0)
    }
    fleet.dispose()
  })

  it('reads the switch from a link and leaves the default to the view', () => {
    const read = (query: string) => readDisplay('milligan', new URLSearchParams(query)).trucks
    expect(read('')).toBeUndefined()
    expect(read('trucks=1')).toBe(true)
    expect(read('trucks=0')).toBe(false)
  })
})
