import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createWalking } from './walking'
import { sportStop, sportGap, approach, sportTrail, roofVertices, type Roof } from './sportCentre'
import { readRoute, routeParams } from './routeLink'
import { searchCampus, type CampusMapData } from './campusJourney'

const network = createWalking(JSON.parse(readFileSync(new URL('./trails.json', import.meta.url), 'utf8')))
const campus = {
  network,
  floors: ['1'],
  directory: { search: () => [], get: () => undefined, pick: () => undefined },
} as unknown as CampusMapData

describe('Northern Sport Centre', () => {
  it('uses the actual L02 endpoint and keeps the candidate outside the trail graph', () => {
    expect(sportGap).toBeCloseTo(9.6, 1)
    const node = sportTrail(network)
    expect(node.coordinate).toEqual(approach[0])
    expect(sportStop.coordinate).toEqual(approach[2])
    expect(network.walkBetween(network.anchor('P01'), node)?.steps.at(-1)?.id).toBe('L02')
    expect(network.walks.nodes[sportStop.id]).toBeUndefined()
    expect(() => sportTrail({ ...network, walks: { ...network.walks, sourceSha256: 'changed' } })).toThrow()
    expect(() =>
      sportTrail({
        ...network,
        walks: { ...network.walks, nodes: { ...network.walks.nodes, n0009: { coordinate: [0, 0] } } },
      }),
    ).toThrow()
  })
  it('keeps the west door distinct from the indoor track', () => {
    for (const label of ['NSC', 'northern sports center', '14-200'])
      expect(searchCampus(campus, label)[0]).toEqual(sportStop)
    expect(searchCampus(campus, '14-304')[0]).toMatchObject({ id: '14-304', level: '14-3' })
  })
  it('decodes the projected roof and walls into finite GPU vertices', () => {
    const roof: Roof = JSON.parse(readFileSync(new URL('./sport-roof.json', import.meta.url), 'utf8'))
    expect(roof.center[1]).toBeCloseTo(53.889, 4)
    expect(roof.rim).toBeGreaterThan(100)
    const vertices = roofVertices(roof)
    expect(vertices.length).toBe((roof.triangles.length + roof.rim * 6) * 6)
    expect(vertices.every(Number.isFinite)).toBe(true)
    expect(Math.max(...roof.vertices.filter((_, i) => i % 3 === 2)) / 100).toBeCloseTo(14.5, 1)
  })
})
describe('Campus route links', () => {
  it('recalculates a named route with all restrictions, preserving unrelated state', () => {
    const saved = readRoute(campus, '?from=P01&to=14-200&instruction=2&profile=nosteps&exclude=06-201&exclude=14-200')!
    expect(saved).toMatchObject({ from: network.anchor('P01'), to: sportStop, index: 1, profile: 'nosteps' })
    expect([...saved.excluded]).toEqual(['06-201', '14-200'])
    const params = routeParams('?x=1&view=site', saved)
    expect(params.get('x')).toBe('1')
    expect(params.has('view')).toBe(false)
    expect(readRoute(campus, params.toString())).toEqual(saved)
    expect(routeParams(params.toString()).toString()).toBe('x=1')
  })
  it('retains map taps on their own edges, and rejects unknown keys or profiles', () => {
    const route = readRoute(campus, '?from=e0236@0.37&to=n0009&instruction=-3')
    expect(route?.from).toMatchObject({ split: { edge: { id: 'e0236' }, t: expect.closeTo(0.37) } })
    expect(route?.index).toBeUndefined()
    for (const query of ['from=missing&to=14-200', 'from=P01&to=14-200&profile=other', 'from=e0236@1.2&to=P01'])
      expect(readRoute(campus, query)).toBeUndefined()
  })
})
