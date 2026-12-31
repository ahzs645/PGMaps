import { describe, expect, it } from 'vitest'
import { rockFaces, rockKinds, type RockPoint } from './rocks'

const cross = ([a, b, c]: RockPoint[]) => {
  const [u, v] = [b.map((n, k) => n - a[k]), c.map((n, k) => n - a[k])]
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
}

describe('rockFaces', () => {
  it.each(rockKinds)('makes a closed %s of the size asked for, seen from outside', (kind) => {
    for (let shape = 0; shape < 8; shape++)
      for (const plain of [false, true]) {
        const faces = rockFaces({ kind, shape, at: [10, 20, 5], size: [1.6, 1, 0.8] }, plain)
        expect(faces).toHaveLength(plain ? 42 : 110)
        const points = faces.flat()
        for (const [k, low, high] of [
          [0, 9.2, 10.8],
          [1, 19.5, 20.5],
          [2, 5, 5.8],
        ]) {
          expect(Math.min(...points.map((p) => p[k]))).toBeCloseTo(low, 1)
          expect(Math.max(...points.map((p) => p[k]))).toBeCloseTo(high, 1)
        }
        // Each edge is shared with one other face, which runs along it the other way.
        const edges = faces.flatMap((face) => face.map((p, i) => `${p}>${face[(i + 1) % 3]}`))
        expect(new Set(edges).size).toBe(edges.length)
        for (const edge of edges) expect(edges).toContain(edge.split('>').reverse().join('>'))
        const volume = faces.reduce(
          (sum, face) => sum + cross(face).reduce((n, v, k) => n + v * (face[0][k] - [10, 20, 5.4][k]), 0) / 6,
          0,
        )
        expect(volume).toBeGreaterThan(0.4)
        expect(volume).toBeLessThan(1.6 * 0.8)
      }
  })

  it('turns its length to the left, and keeps the shape of a place', () => {
    const rock = { at: [3, 4, 0], size: [2, 1, 1] } as const
    const across = rockFaces({ ...rock, turn: 90 }).flat()
    expect(Math.max(...across.map(([, y]) => y))).toBeCloseTo(5, 1)
    expect(Math.max(...across.map(([x]) => x))).toBeCloseTo(3.5, 1)
    expect(rockFaces(rock)).toEqual(rockFaces(rock))
    expect(rockFaces(rock)).not.toEqual(rockFaces({ ...rock, at: [3.5, 4, 0] }))
  })
})
