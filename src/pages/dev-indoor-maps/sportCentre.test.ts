import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import { fitCampus, original } from './alignment'
import { venueFrame, shellVertices, storeyElevation } from './mapFloors'
import { describe, expect, it } from 'vitest'
import { createWalking } from './walking'
import { sportStop, sportGap, approach, sportTrail, SPORT_SKIRT } from './sportCentre'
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
  it('draws the CAD shell at the same origin and heights as the three floors', () => {
    const shell = decodeOpenIndoorDrawing(gunzipSync(readFileSync(new URL('./sport-exterior.bin', import.meta.url))))
    const frame = venueFrame('14', fitCampus(original))
    const base = storeyElevation('14-1')
    const foot = base - SPORT_SKIRT
    const vertices = shellVertices(shell, frame, false, { base, foot })
    expect(vertices.length).toBe(shell.indices.length * 6)
    expect(vertices.every(Number.isFinite)).toBe(true)
    const heights = vertices.filter((_, i) => i % 6 === 2).map((h) => h / frame.metre)
    expect(Math.min(...heights)).toBeCloseTo(foot)
    // The crown of the halls, from LiDAR (prepare-sport.py).
    expect(Math.max(...heights)).toBeCloseTo(base + 18.4)
    for (const level of ['14-2', '14-3'] as const)
      expect(heights.some((h) => Math.abs(h - storeyElevation(level)) < 0.001)).toBe(true)
    const [lng, lat] = frame.at(-15.2, 63.5)
    expect(lng).toBeCloseTo(sportStop.coordinate[0], 5)
    expect(lat).toBeCloseTo(sportStop.coordinate[1], 5)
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
