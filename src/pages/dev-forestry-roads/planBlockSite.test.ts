import { describe, expect, it } from 'vitest'
import { LOCAL_PLANE_EPSG } from '@/lib/geo/projectedCrs'
import { isPlanRoad, planBlockSite, planRoute, roadSiteMatches } from './planBlockSite'
import type { RoadStation } from './types'
import { parseProject, serializeProject } from './project'
import { createDemoProject } from './terrain'

const west = [
  [-122.7, 53.8],
  [-122.69, 53.8],
  [-122.7, 53.81],
  [-122.7, 53.8],
]
const east = west.map(([x, y]) => [x + 0.03, y])
const hole = [
  [-122.698, 53.802],
  [-122.698, 53.803],
  [-122.697, 53.802],
  [-122.698, 53.802],
]
const proposal = { name: 'North', schedule: 'Deferred', year: 2038, shape: 'Along ridge' }

describe('road access to a scheduled block', () => {
  it('keeps holes, labels each part for routing and carries timing only as proposed', () => {
    const geometry = { type: 'MultiPolygon' as const, coordinates: [[west, hole], [east]] }
    const site = planBlockSite({ ...proposal, geometry }, ['North · 2038 · Deferred'])
    expect(site.name).toBe('North · 2038 · Deferred (2)')
    expect(site.bounds[0]).toBeLessThan(-122.7)
    expect(site.bounds[2]).toBeGreaterThan(-122.66)
    expect(site.centre[0]).toBeCloseTo(-122.68)
    const project = parseProject(serializeProject({ ...createDemoProject(), context: site.context }))
    expect(roadSiteMatches({ ...proposal, geometry }, project.context)).toBe(true)
    expect(roadSiteMatches({ ...proposal, geometry, year: 2041 }, project.context)).toBe(false)
    expect(roadSiteMatches({ ...proposal, geometry }, project.context.slice(1))).toBe(false)
    expect(
      roadSiteMatches({ ...proposal, geometry: { ...geometry, coordinates: [[west], [east]] } }, project.context),
    ).toBe(false)
    expect(project.context.map((part) => part.name)).toEqual(['North (part 1)', 'North (part 2)'])
    expect(project.context.map((part) => part.geometry.coordinates)).toEqual(geometry.coordinates)
    for (const part of project.context) {
      expect(part.kind).toBe('harvest')
      expect(part.attributes).toEqual({ schedule: 'Deferred', shape: 'Along ridge', proposedYear: 2038 })
      expect(part.harvestEvidence).toMatchObject({ source: 'user', status: 'proposed', yearMethod: 'unknown' })
      expect(part.harvestEvidence?.startYear).toBeUndefined()
      expect(part.harvestEvidence?.endYear).toBeUndefined()
    }
  })

  it('brings the road the plan would build to, unreviewed and apart from the block', () => {
    const geometry = { type: 'Polygon' as const, coordinates: [west] }
    const line: [number, number][] = [
      [-122.75, 53.8],
      [-122.74, 53.82],
    ]
    const block = { ...proposal, geometry, nearestRoad: { name: 'Pit Road (road atlas)', line } }
    const { context } = planBlockSite(block, [])
    const project = parseProject(serializeProject({ ...createDemoProject(), context }))
    expect(project.context.filter(isPlanRoad)).toMatchObject([
      { kind: 'existing-road', name: 'Pit Road (road atlas)', roadEvidence: { reuseAllowed: false } },
    ])
    expect(roadSiteMatches(block, project.context)).toBe(true)
  })

  it('refuses invalid geometry before a terrain read or a project switch', () => {
    const geometry = { type: 'Polygon' as const, coordinates: [[...west, [0, 0]]] }
    expect(() => planBlockSite({ ...proposal, geometry }, [])).toThrow(/rings must be closed/)
  })
})

describe('keeping a route for Visual quality', () => {
  const centerline: [number, number][] = [
    [-122.75, 53.8],
    [-122.74, 53.8],
    [-122.73, 53.81],
  ]
  const section = { complete: true, leftDaylightM: 4, rightDaylightM: 5, clearingWidthM: 15 }
  const analysis = {
    length: 2104,
    centerline,
    stations: [
      { chainage: 0, ...section },
      { chainage: 1000, ...section },
      { chainage: 2104, ...section, rightDaylightM: 7 },
    ] as RoadStation[],
  }
  const project = createDemoProject()

  it('copies every point of the fitted road, independent of edits to either copy', () => {
    const route = planRoute(project, 'Spur', analysis)
    expect(route).toEqual({
      name: 'Spur',
      project: project.name,
      geometry: { type: 'LineString', coordinates: centerline },
      width: 9.5,
      widthFrom: 'design',
      clearing: 15,
    })
    // A compared route drops the goals it won, which say nothing once it is chosen.
    expect(planRoute(project, 'North → FSR · Shortest · Lowest cost', analysis)!.name).toBe('North → FSR')
    route!.geometry.coordinates[1][0] = -123
    expect(centerline[1][0]).toBe(-122.74)
  })

  it('gives no width when most of the road has no complete section', () => {
    const stations = analysis.stations.map((s, i) => (i === 2 ? { ...s, complete: false } : s))
    expect(planRoute(project, 'Spur', { ...analysis, stations })).not.toHaveProperty('width')
    expect(planRoute(project, 'Spur', { ...analysis, stations: [] })).not.toHaveProperty('width')
  })

  it('excludes placeholders, unmapped planes and results left on screen after errors', () => {
    expect(planRoute({ ...project, designPlaceholderId: project.activeAlignmentId }, 'Spur', analysis)).toBeUndefined()
    expect(
      planRoute({ ...project, terrain: { ...project.terrain, epsg: LOCAL_PLANE_EPSG } }, 'Spur', analysis),
    ).toBeUndefined()
    expect(planRoute(project, 'Spur', { ...analysis, invalidInput: { message: 'Invalid' } })).toBeUndefined()
    expect(planRoute(project, 'Spur', { ...analysis, length: NaN })).toBeUndefined()
    expect(planRoute(project, 'Spur', { ...analysis, centerline: [] })).toBeUndefined()
  })
})
