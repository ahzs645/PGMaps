import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { openNetwork } from './drawnLink'
import type { CityAccess, LonLat, RideNetwork } from './types'

// Four corners of a street about 1.5 km long, the shop at one end, an hour's calm ride from the other.
const lon = [0, 0.005, 0.01, 0.015]
const network: RideNetwork = {
  lon: lon.map((x) => x * 1e5),
  lat: [0, 0, 0, 0],
  height: [0, 0, 0, 0],
  rank: [0, 0, 0, 0],
  halfWait: [0, 0, 0, 0],
  arcs: { count: [1, 1, 1, 0], to: [1, 2, 3], cost: [12000, 12000, 12000] },
  homes: { node: [3, 1], block: [0, 1], share: [1, 1] },
  targets: [{ service: 'shop', zone: -1, seeds: [[0, 0]], near: '11' }],
  goals: [{ id: 'shops', services: ['shop'] }],
  rules: { stepMetres: 25, snapMetres: 25, meetMetres: 40, kmh: 15, climbSecondsPerMetre: 6 },
}
const city = {
  blocks: { people: [100, 50], elementary: [0, 0], secondary: [0, 0], quintile: [1, 1] },
  services: [{ id: 'shop', standard: 10, who: 'everyone' }],
} as unknown as CityAccess
const line: LonLat[] = [
  [0, 0],
  [0.015, 0],
]

describe('a drawn link', () => {
  const { tryLink } = openNetwork(network, city)
  it('counts the people it brings within the standard', () => {
    const drawn = tryLink('shops', [], line)
    expect(drawn.km).toBeCloseTo(1.67, 2)
    expect(drawn.meets).toBe(4)
    expect(drawn.people).toBe(150)
    expect([drawn.before, drawn.after]).toEqual([0, 1])
  })
  it('adds nothing where a link already runs, or where it meets no street', () => {
    expect(tryLink('shops', [line], line).gain).toBe(0)
    const away = tryLink(
      'shops',
      [],
      [
        [0, 1],
        [0.01, 1],
      ],
    )
    expect([away.meets, away.gain, away.after]).toEqual([0, 0, 0])
  })
})

describe('an order by an index', () => {
  const read = (name: string) =>
    JSON.parse(readFileSync(`public/data/city-access/prince-george${name}`, 'utf8')) as unknown
  const published = read('.json') as CityAccess
  const lines = (read('-links.geojson') as GeoJSON.FeatureCollection<GeoJSON.LineString>).features.map(
    ({ geometry }) => geometry.coordinates as LonLat[],
  )
  const opened = openNetwork(read('-rides.json') as RideNetwork, published)
  const goal = published.links.goals.find(({ id }) => id === 'deprived')!
  const everyone = opened.order(goal.id, lines)

  it('has the published first links when everyone counts the same, near-ties up to two places apart', () => {
    expect(everyone.share).toBeCloseTo(goal.share, 3)
    // The network the page reads is rounded.
    const first = everyone.steps.slice(0, 20)
    expect(new Set(first.map(({ link }) => link))).toEqual(new Set(goal.steps.slice(0, 20).map(({ link }) => link)))
    first.forEach(({ link }, place) =>
      expect(Math.abs(goal.steps.findIndex((step) => step.link === link) - place)).toBeLessThanOrEqual(2),
    )
    const half = opened.order(
      goal.id,
      lines,
      published.blocks.id.map(() => 0.5),
    )
    expect(half.steps.map(({ link }) => link)).toEqual(everyone.steps.map(({ link }) => link))
    expect(half.steps[0].gain).toBeCloseTo(everyone.steps[0].gain / 2)
    expect(half.steps[0].people).toBe(everyone.steps[0].people)
  })

  it('goes where the people who count are, and still reports everyone', () => {
    const area = published.blocks.area[published.blocks.quintile.indexOf(5)]
    const only = opened.order(
      goal.id,
      lines,
      published.blocks.area.map((name) => (name === area ? 1 : 0)),
    )
    expect(only.share).toBe(everyone.share)
    expect(only.steps[0].gain).toBeLessThan(everyone.steps[0].gain)
    const nobody = opened.order(
      goal.id,
      lines,
      published.blocks.id.map(() => 0),
    )
    expect(nobody.steps).toEqual([])
  })
})
