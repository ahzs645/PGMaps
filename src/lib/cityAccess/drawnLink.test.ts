import { describe, expect, it } from 'vitest'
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
  rules: { stepMetres: 25, snapMetres: 25, kmh: 15, climbSecondsPerMetre: 6 },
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
  const tryLink = openNetwork(network, city)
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
