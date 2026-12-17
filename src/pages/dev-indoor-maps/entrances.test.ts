import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { fitCampus, original, shellHash } from './alignment'
import { reviewEntrances, entranceSurvey } from './entrances'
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
