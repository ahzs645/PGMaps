import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { fitCampus, modelMetres, original, shellHash } from './alignment'
import { deckWalk, doorStrip, doorWalks } from './deckWalk'
import { venueFrame, venueOf } from './mapFloors'
import { sportStop, sportTrail } from './sportCentre'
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
      '2.2 m outside the City outline',
      '4.4 m outside the City outline',
    ])
    expect(rows[1].indoorDoor).toBeNull()
    expect(rows[3]).toMatchObject({ floor: '1', level: '1.25', height: 1 })
    const survey = entranceSurvey(rows)
    expect(survey.features.map((e) => e.properties.gap_m)).toEqual([11.3, 1.5, 11.3, 11.3])
    expect(survey.features.map((e) => e.properties.terrain_cgvd2013_m)).toEqual([765.3, 766.2, null, 761.3])
    for (const { properties: p, geometry: g } of survey.features) {
      expect(g.coordinates).toHaveLength(p.room === '07-211' ? 2 : 3)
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
    expect(tips.size).toBe(2)
    for (const edge of revised.walks.edges)
      expect(
        tips.has(
          revised.component({ id: edge.from, node: edge.from, name: edge.id, coordinate: revised.point(edge.from) }),
        ),
      ).toBe(true)
    expect(rows).toHaveLength(29)
    expect(new Set(rows.map((e) => e.room)).size).toBe(rows.length)
    expect(rows.some((e) => e.room === '07-211')).toBe(false)
    const lounge = rows.filter((e) => e.indoorRoom === '07-217')
    expect(lounge.map((e) => e.room).sort()).toEqual(['07-217 north', '07-217 south'])
    expect(lounge.map((e) => e.door.key)).toEqual(['07-217', '07-217'])
    expect(lounge[0].tip).toEqual(lounge[1].tip)
    expect(lounge[0].stop.id).not.toBe(lounge[1].stop.id)
    expect(rows.find((e) => e.room === '10-B500')).toMatchObject({
      floor: 'B',
      height: -2.2,
      role: 'Local shared area',
    })
    const deck = deckWalk(revised)!
    const paths = doorWalks(rows, revised, deck)
    expect(paths).toHaveLength(rows.length + 2)
    const sport = paths.find((w) => w.storey === '14-2')!
    expect(sport.path[0]).toEqual(sportTrail(revised).coordinate)
    expect(sport.path.at(-1)).toEqual(sportStop.coordinate)
    expect(deck.busRamp?.fraction).toBeCloseTo(0.675, 2)
    for (const row of rows) {
      const index = row.sill!
      expect(index, row.room).toBeGreaterThan(0)
      const walk = paths.find((w) => w.path.includes(row.approach[index]))!
      expect(walk.storey).toBe(row.floor)
      expect(walk.path.at(-1)).toEqual(row.approach[index])
      expect(walk.path).toContainEqual(deck.pin(row.stop))
      if (row.room === '09-201') {
        // The lobby branch, double doors and final outdoor spur share a straight line.
        const [branch, sill, outside] = row.approach.slice(index - 1).map((p) => modelMetres(fit.inverse(p)!))
        expect(sill[0]).toBeCloseTo(38.745, 3)
        expect(sill[1]).toBeCloseTo(-61.558, 3)
        expect(outside[0]).toBeGreaterThan(sill[0])
        const slope = (outside[1] - branch[1]) / (outside[0] - branch[0])
        expect(Math.abs(branch[1] + slope * (sill[0] - branch[0]) - sill[1])).toBeLessThan(0.001)
        expect(row.gap).toBeLessThan(14)
      }
      if (row.room === '09-260') {
        // W12 must stop outside the double doors beside 09-267. Its old
        // endpoint was inside, reversing the last segment through the wall.
        expect(index).toBe(2)
        const east = row.approach.map((point) => modelMetres(fit.inverse(point)!)[0])
        expect(east[3] - east[2]).toBeGreaterThan(0.7)
        expect(east.every((x, i) => !i || x > east[i - 1])).toBe(true)
      }
      if (row.room === '07-100') expect(walk.edges).toContain('e3204')
      if (['04-260', '04-S202', '05-200'].includes(row.room)) expect(walk.onDeck).toBe(true)
    }
    for (const walk of paths) {
      const frame = venueFrame(venueOf(walk.storey), fit)
      for (const start of [walk.sill - 3, walk.sill + 3]) {
        const strip = doorStrip(frame, walk, start)
        expect(strip.every(Number.isFinite)).toBe(true)
        expect(strip[2] / frame.metre).toBeCloseTo(start, 3)
        // The midpoint of the last cross-section stays on the actual door
        // even as the DEM changes at the other end of the strip.
        const last = strip.slice(-18)
        const target = frame.locate(walk.path.at(-1)!, walk.sill + 0.025)
        target.forEach((value, i) => {
          expect(((last[i] + last[12 + i]) / 2 - value) / frame.metre).toBeCloseTo(0, 3)
        })
      }
    }
    const features = entranceSurvey(rows).features
    for (const [i, e] of rows.entries()) {
      expect(e.gap, e.room).toBeLessThanOrEqual(maxEntranceGap)
      expect(e.approach[0]).toEqual(e.tip)
      expect(e.approach.at(-1)).toEqual(e.stop.coordinate)
      expect(features[i].geometry.coordinates).toEqual(e.approach)
      if (!proposal.candidates.some(({ room }) => room === e.room)) {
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
