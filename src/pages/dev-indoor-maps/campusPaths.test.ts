import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { CampusPaths } from './campusPaths'
import { createWalking, type TrailPacket } from './walking'
import { searchCampus, type CampusMapData } from './campusJourney'
import { readRoute } from './routeLink'

const load = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
const packet: TrailPacket = load('./trails.json')
const patch: CampusPaths = load('./campus-paths.json')
const network = createWalking(packet, patch)
const { walks, choices, originalChoices, anchor, walkBetween } = network
const campus = { network, directory: { search: () => [] } } as unknown as CampusMapData
describe('UNBC revised paths', () => {
  it('preserves the original upload, pins the patch and retains a decision for every suggestion', () => {
    expect(packet).toEqual(load('./trails.json'))
    expect(() => createWalking({ ...packet, sourceSha256: 'other' }, patch)).toThrow(/realigned/)
    expect(originalChoices).toHaveLength(20)
    expect(choices).toHaveLength(36)
    expect(walks.review).toHaveLength(35)
    expect(walks.review.every((d) => d.nearby && d.outcome)).toBe(true)
    expect(walks.review.filter((d) => d.outcome === 'Accepted for planning')).toHaveLength(25)
    expect(walks.edges.filter((e) => e.assumptionId)).toHaveLength(20)
    expect(new Set(walks.edges.map((e) => e.id)).size).toBe(walks.edges.length)
    expect(walks.edges.every((e) => e.lengthMetres > 0 && walks.nodes[e.from] && walks.nodes[e.to])).toBe(true)
    expect(new Set(walks.edges.flatMap((e) => e.sourceRoute ?? []))).toEqual(
      new Set([...network.pathIds, ...patch.additions.map((p) => p.id)]),
    )
    for (const n of ['n0304', 'n0313', 'n0079', 'n0009', 'n0245', 'n0246'])
      expect(walks.nodes[n]).toEqual(packet.nodes[n])
  })
  it('connects all walking stops in both directions except for the indoor crossing at Building 4', () => {
    for (const a of choices)
      for (const b of choices)
        if (a < b) {
          const forward = walkBetween(anchor(a), anchor(b))
          const reverse = walkBetween(anchor(b), anchor(a))
          if (a === 'L16' || b === 'L16') {
            expect(forward).toBeNull()
            expect(reverse).toBeNull()
          } else {
            expect(forward!.metres).toBeGreaterThan(0)
            expect(forward!.metres).toBeCloseTo(reverse!.metres, 6)
            expect(forward!.coordinates.at(-1)).toEqual(anchor(b).coordinate)
          }
        }
    expect(walks.edges.some((e) => e.assumptionId === 'M01')).toBe(false)
    expect(readRoute(campus, '?from=P01&to=e0343@0.2')).toBeUndefined()
  })
  it('allows new paths in search and route links, including stops picked along an edge', () => {
    for (const { id, name } of patch.additions) {
      expect(searchCampus(campus, name)).toContainEqual(anchor(id))
      const edge = walks.edges.find((e) => e.sourceRoute === id)!
      const result = readRoute(campus, '?from=' + id + '&to=' + edge.id + '@0.4')
      expect(result?.from).toEqual(anchor(id))
      expect(result?.to).toMatchObject({ split: { edge } })
    }
  })
  it('keeps the four maintenance bands and vehicle references out of the router', () => {
    const snow = load('./unbc-winter.geojson') as GeoJSON.FeatureCollection
    const overlaps = load('./unbc-road-overlaps.geojson') as GeoJSON.FeatureCollection
    expect(overlaps.features).toHaveLength(24)
    expect(overlaps.features.filter((x) => x.properties!.angle_deg >= 45)).toHaveLength(19)
    // Join the Library walk to L04 on the west side of Ring Road.
    expect(overlaps.features.some((x) => x.properties!.trail === 'W11')).toBe(false)
    expect(walkBetween(anchor('W11'), anchor('P01'))!.steps[0].id).toBe('W11')
    const roads = load('./unbc-roads.geojson') as GeoJSON.FeatureCollection
    expect(snow.features.map((f) => f.properties!.priority)).toEqual([1, 2, 3, 4])
    expect(new Set(roads.features.map((f) => f.properties!.category))).toEqual(
      new Set(['road', 'loop', 'track', 'service', 'parking']),
    )
    expect(
      roads.features.filter((f) => f.properties!.category === 'loop').every((f) => f.properties!.oneway === 'yes'),
    ).toBe(true)
    for (const record of [...roads.features, ...snow.features]) expect(choices).not.toContain(record.properties!.id)
  })
})
