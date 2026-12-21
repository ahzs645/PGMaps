import { describe, expect, it } from 'vitest'
import { planBlockSite } from './planBlockSite'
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

  it('refuses invalid geometry before a terrain read or a project switch', () => {
    const geometry = { type: 'Polygon' as const, coordinates: [[...west, [0, 0]]] }
    expect(() => planBlockSite({ ...proposal, geometry }, [])).toThrow(/rings must be closed/)
  })
})
