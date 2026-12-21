import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { fitCampus, original, shellHash } from './alignment'
import { reviewEntrances, entranceSurvey, maxEntranceGap } from './entrances'
import { createWalking } from './walking'
import proposal from './entrances.json'
import type { Campus, Floor } from './campus'

const fit = fitCampus(original)
const network = createWalking(JSON.parse(readFileSync(new URL('./trails.json', import.meta.url), 'utf8')))
const campus = {
  network,
  outlineHash: shellHash,
  manifest: { schemaVersion: 1 as const, id: 'unbc', revision: proposal.graph, outline: shellHash },
  directory: {
    pick: (name: string, floor: Floor) => ({ key: name, name, floor, description: '', local: [0, 0] }),
  } as Campus['directory'],
}
describe('UNBC entrance estimates', () => {
  it('separates a nearby trail from physical proof of an entrance', () => {
    const rows = reviewEntrances(campus, fit)
    expect(rows.map((e) => e.location)).toEqual([
      'on the City outline',
      '2.6 m inside the City outline',
      '0.1 m outside the City outline',
      '4.4 m outside the City outline',
    ])
    expect(rows[1].indoorDoor).toBeNull()
    expect(rows[3]).toMatchObject({ floor: '1', level: '1.25', height: 1 })
    const survey = entranceSurvey(rows)
    expect(survey.features.map((e) => e.properties.gap_m)).toEqual([11.4, 1.8, 6, 10.9])
    expect(survey.features.map((e) => e.properties.terrain_cgvd2013_m)).toEqual([765.3, 766.2, 766.0, 761.3])
    for (const { properties: p, geometry: g } of survey.features) {
      expect(g.coordinates).toHaveLength(2)
      expect(p.door_lon).toBeNull()
      expect(p.door_elev_m).toBeNull()
      expect(p.path_elev_m).toBeNull()
      expect(p.step_free).toBe('Unknown')
    }
  })
  it('pins every estimated threshold to a reachable stop and continues to distinguish ground controls', () => {
    const patch = JSON.parse(readFileSync(new URL('./campus-paths.json', import.meta.url), 'utf8'))
    const revised = createWalking(
      network.source,
      patch,
      JSON.parse(readFileSync(new URL('./approaches.json', import.meta.url), 'utf8')),
    )
    const rows = reviewEntrances({ ...campus, network: revised }, fit)
    const tips = new Set(rows.map((e) => revised.component(e.stop)))
    expect(tips.size).toBe(4)
    for (const edge of revised.walks.edges)
      expect(
        tips.has(
          revised.component({ id: edge.from, node: edge.from, name: edge.id, coordinate: revised.point(edge.from) }),
        ),
      ).toBe(true)
    expect(new Set(rows.map((e) => e.room)).size).toBe(22)
    const features = entranceSurvey(rows).features
    for (const [i, e] of rows.entries()) {
      expect(e.gap, e.room).toBeLessThanOrEqual(maxEntranceGap)
      expect(e.approach[0]).toEqual(e.tip)
      expect(e.approach.at(-1)).toEqual(e.stop.coordinate)
      expect(features[i].geometry.coordinates).toEqual(e.approach)
      if (i >= 4) {
        expect(e.approach.length).toBeGreaterThan(2)
        expect(e.levelAgrees).toBeUndefined()
        expect(features[i].properties.public_access).toBe('Unknown')
      }
    }
  })
  it('refuses stale graphs, drawings and changed trail endpoints', () => {
    expect(() => reviewEntrances({ ...campus, manifest: { ...campus.manifest, revision: 'old' } }, fit)).toThrow()
    expect(() => reviewEntrances({ ...campus, outlineHash: 'old' }, fit)).toThrow()
    expect(() =>
      reviewEntrances({ ...campus, network: { ...network, walks: { ...network.walks, sourceSha256: 'old' } } }, fit),
    ).toThrow()
    expect(() =>
      reviewEntrances({ ...campus, network: { ...network, busLoopEntry: network.anchor('P01') } }, fit),
    ).toThrow()
  })
})
