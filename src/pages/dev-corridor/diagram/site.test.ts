import { contourPaths } from './contours'
import { describe, expect, it } from 'vitest'
import type { XY } from '../city/sceneData'
import { clipPath, siteExtent } from './clip'
import { cityToDiagram, diagramToCity, readCentre } from './links'
import { citySite, newProject } from './model'
import {
  boundary,
  cityCentre,
  cropBuildings,
  emptyContext,
  floorAt,
  geographic,
  localPoint,
  siteBounds,
  siteFor,
  study,
  type Building,
} from './site'
import { imageZoom, joinBuildings } from './world'

const block = (id: string, west: number, east: number): Building => ({
  id,
  name: 'Site',
  height: null,
  use: 'regular',
  at: [(east + west) / 2, 0],
  rings: [
    [
      [west, -5],
      [east, -5],
      [east, 5],
      [west, 5],
      [west, -5],
    ],
  ],
})

describe('the two site frames', () => {
  it('keeps the city pivot and the diagram time across the Corridor handoff', () => {
    const destination = cityToDiagram([125.43, -25.01], 700, '2026-12-21', 855)
    const params = new URL(destination, 'https://pgmaps.test').searchParams
    const p = newProject(true, params)
    expect(params.get('view')).toBe('diagram')
    expect(cityCentre(p.site)[0]).toBeCloseTo(125.43)
    expect(cityCentre(p.site)[1]).toBeCloseTo(-25.01)
    expect(p.radius).toBe(700)
    expect(p.clock).toMatchObject({ date: '2026-12-21', minute: 855 })
    expect(diagramToCity(cityCentre(p.site), p.radius, p.clock.minute)).toBe(
      '/dev/corridor?view=city&mode=surface&camera=125.43,-25.01,0,48,1400&r=700&light=855',
    )
  })
  it('ignores a malformed handoff and keeps the camera on the sheet', () => {
    for (const query of ['NaN,2', '2,', '23,5,7', '2,5000', 'undefined,0', '2e2,0'])
      expect(readCentre(new URLSearchParams({ centre: query }))).toBeNull()
    expect(newProject(true, new URLSearchParams('radius=Infinity&day=2026-02-29&minute=-1'))).toEqual(newProject(true))
  })
  it('round-trips local metres both on and off the city sheet', () => {
    for (const site of [
      citySite([110, -290]),
      siteFor('Vancouver', -123.1207, 49.2827),
      siteFor('Sydney', 151.21, -33.86),
    ]) {
      const point: XY = [845, -1005]
      const [x, z] = localPoint(site, ...geographic(site, point))
      expect(x).toBeCloseTo(point[0], 6)
      expect(z).toBeCloseTo(point[1], 6)
      const [w, s, e, n] = siteBounds(site, 1200)
      expect(w).toBeLessThan(site.lng)
      expect(e).toBeGreaterThan(site.lng)
      expect(s).toBeLessThan(site.lat)
      expect(n).toBeGreaterThan(site.lat)
    }
  })
  it('finds a local time zone and limits imagery at high latitude and the date line', () => {
    const site = siteFor('Singapore', 103.8198, 1.3521)
    expect(site.zone).toBe('Asia/Singapore')
    expect(imageZoom({ site, radius: 1200 }, 0)).toBeLessThan(imageZoom({ site, radius: 100 }, 0))
    expect(() => siteBounds({ ...site, lng: 179.999 }, 500)).toThrow(/map limit/)
    expect(() => siteBounds({ ...site, lat: 87 }, 500)).toThrow(/map limit/)
    expect(() => siteFor('Invalid', -122, NaN)).toThrow(/latitude/)
  })
  it('uses centre-relative relief and never extrudes missing samples', () => {
    const data = { ...emptyContext('fixture'), elevation: ([x]: XY) => (x < 0 ? NaN : 550 + x) }
    const s = { ...newProject(true).style, terrain: true, relief: 2, elevation: 8 }
    const terrain = floorAt(data, s)
    expect(terrain.origin).toBe(550)
    expect(terrain.sample([5, 0])).toBe(18)
    expect(terrain.sample([-5, 0])).toBe(8)
    expect(floorAt(data, { ...s, terrain: false }).sample([5, 0])).toBe(8)
  })
})
describe('clipping and tile joins', () => {
  it('clips a road crossing a circle with no internal vertices', () => {
    expect(
      clipPath(
        [
          [-8, 3],
          [8, 3],
        ],
        5,
      ),
    ).toEqual([
      [
        [-4, 3],
        [4, 3],
      ],
    ])
    expect(
      clipPath(
        [
          [-8, 5],
          [8, 5],
        ],
        5,
      ),
    ).toEqual([])
    expect(
      clipPath(
        [
          [-8, 6],
          [8, 6],
        ],
        5,
      ),
    ).toEqual([])
  })
  it('keeps fragments on separate sides of a gap apart for both boundaries', () => {
    const path: XY[] = [
      [-5, 0],
      [20, 0],
      [20, 2],
      [0, 2],
      [0, 2],
    ]
    for (const style of ['square', 'circle'] as const) {
      const pieces = clipPath(path, siteExtent(10, style))
      expect(pieces).toHaveLength(2)
      expect(pieces[0]).toEqual([
        [-5, 0],
        [10, 0],
      ])
      expect(pieces[1].at(-1)).toEqual([0, 2])
    }
    expect(
      clipPath(
        [
          [5, 0],
          [5, 4],
        ],
        [0, 0, 4, 4],
      ),
    ).toEqual([])
  })
  it('retains a courtyard through a cut without inventing building heights', () => {
    const building = block('b', -25, 25)
    building.rings.push(boundary(2, 'square'))
    const [result] = cropBuildings([building], 10, 'circle')
    expect(result.height).toBeNull()
    expect(result.rings).toHaveLength(2)
    for (const ring of result.rings) {
      expect(ring[0]).toEqual(ring.at(-1))
      for (const [x, z] of ring) expect(Math.hypot(x, z)).toBeLessThanOrEqual(10 + 1e-8)
    }
  })
  it('joins shared IDs across a tile edge and only assigns a point inside the building', () => {
    const buildings = [block('b', -14, 0), block('b', 0, 14), block('c', 18, 22)]
    const merged = joinBuildings(buildings, [
      { at: [-4, 2], name: 'School', use: 'education' },
      { at: [17, 0], name: 'Hospital', use: 'health' },
    ])
    expect(merged).toHaveLength(2)
    expect(merged[0]).toMatchObject({ name: 'School', use: 'education', height: null, at: [0, 0] })
    expect(merged[1]).toMatchObject({ name: 'Site', use: 'regular' })
    expect(buildings[0].name).toBe('Site')
  })
  it('uses a consistent extent for objects and road segments', () => {
    const data = emptyContext('fixture')
    data.roads.push({
      name: 'street',
      kind: 'local',
      path: [
        [-10, 0],
        [25, 0],
      ],
    })
    data.buildings.push(block('outside', 12, 25))
    data.trees.push({ id: '1', at: [9, 9], height: null, species: 'tree' })
    const circle = study(data, { radius: 10, style: { footprint: 'circle' } })
    expect(circle.buildings).toHaveLength(0)
    expect(circle.trees).toHaveLength(0)
    expect(circle.roads[0].path).toEqual([
      [-10, 0],
      [10, 0],
    ])
    expect(study(data, { radius: 10, style: { footprint: 'square' } }).trees).toHaveLength(1)
  })
})

it('shares only the drawn contours and recalculates after an interval or boundary changes', () => {
  const terrain = { ...emptyContext('Plane'), elevation: ([x, z]: XY) => x + z }
  const settings = { footprint: 'circle' as const, contourStep: 5 }
  const round = contourPaths(terrain, 30, settings)
  expect(round.count).toBeGreaterThan(0)
  expect(round.levels.flatMap((level) => level.lines.flat()).every(([x, z]) => Math.hypot(x, z) <= 30 + 1e-7)).toBe(
    true,
  )
  expect(contourPaths(terrain, 30, settings)).toBe(round)
  expect(contourPaths(terrain, 30, { ...settings, footprint: 'square' }).levels.length).toBeGreaterThan(
    round.levels.length,
  )
  expect(contourPaths(terrain, 30, { ...settings, contourStep: 10 }).count).toBeLessThan(round.count)
})
