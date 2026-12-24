import { describe, expect, it } from 'vitest'
import siteFile from './campus-site.json'
import { readCampusSite, siteToMap } from './campusSite'
import { shellOwners, withoutBuildings } from './shellOwners'

const site = readCampusSite(siteFile)
// Metres from the first building's own first corner are enough: the frame only has to be the same for both.
const frame = {
  metre: 1,
  locate: ([lng, lat]: readonly [number, number], height: number): [number, number, number] => [
    (lng + 122.8138) * 65_600,
    (lat - 53.893) * 111_250,
    height,
  ],
}
const triangle = ([x, y]: number[], size = 0.1) =>
  [
    [x, y],
    [x + size, y],
    [x, y + size],
  ].flatMap(([a, b]) => [a, b, 3, 0.5, 0.5, 0.5])

/** A point well inside a building: of a grid over it, the one farthest from its corners. */
function within(id: string) {
  const ring = site.buildings
    .find((b) => b.id === id)!
    .parts[0][0].map((at) => frame.locate(siteToMap(site, at) as [number, number], 0))
  const [xs, ys] = [ring.map(([x]) => x), ring.map(([, y]) => y)]
  let best = { far: 0, at: [0, 0] }
  for (let x = Math.min(...xs); x < Math.max(...xs); x += 2)
    for (let y = Math.min(...ys); y < Math.max(...ys); y += 2) {
      const inside = ring.reduce((odd, [ax, ay], i) => {
        const [bx, by] = ring.at(i - 1)!
        return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !odd : odd
      }, false)
      const far = Math.min(...ring.map(([a, b]) => Math.hypot(a - x, b - y)))
      if (inside && far > best.far) best = { far, at: [x, y] }
    }
  return best.at
}

describe('shell owners', () => {
  const vertices = new Float32Array(['03', '09', '10'].flatMap((id) => triangle(within(id))))
  const owners = shellOwners(vertices, frame, site, ['03', '04', '05', '06', '07', '08', '09', '10'])
  it('gives each triangle to the building it is part of', () => {
    expect(owners).toEqual(['03', '09', '10'])
  })
  it('folds up what is left out and keeps the rest in its place', () => {
    const out = withoutBuildings(vertices, owners, new Set(['09']))
    expect(out).toHaveLength(vertices.length)
    expect([...out.slice(0, 18)]).toEqual([...vertices.slice(0, 18)])
    expect([...out.slice(36)]).toEqual([...vertices.slice(36)])
    expect(new Set([18, 24, 30].map((i) => out.slice(i, i + 3).join())).size).toBe(1)
    expect(withoutBuildings(vertices, owners, new Set(['14']))).toBe(vertices)
  })
})
