import clip from 'polygon-clipping'
import { area, type Shape, type Mix, type XY } from './grid'

interface Unit {
  shape: Shape
  mix: Mix
  id: string
  stand: string
  ha: number
  summary: { values: { sph: number; top: number | null } } | null
}
function edges(s: Shape) {
  const keys: string[] = []
  const key = ([x, y]: XY) => x.toFixed(5) + ',' + y.toFixed(5)
  for (const p of s)
    for (const r of p)
      for (let i = 1; i < r.length; i++) {
        const a = key(r[i - 1]),
          b = key(r[i])
        if (a !== b) keys.push(a < b ? a + ' ' + b : b + ' ' + a)
      }
  return keys
}
/** Adjacent clipped hexagons compute the same boundary intersection independently.
 * A difference of one floating-point step can leave an open ring in the sweep.
 * Use the hex grid's micrometre precision just for the dissolve. */
function standShape(cells: Unit[]): Shape {
  if (cells.length === 1) return cells[0].shape
  const parts = cells.flatMap((c) =>
    c.shape.map((p) => p.map((r) => r.map(([x, y]): XY => [+x.toFixed(6), +y.toFixed(6)]))),
  )
  const joined = clip.union(parts)
  const expected = cells.reduce((sum, cell) => sum + area(cell.shape), 0)
  if (Math.abs(area(joined) - expected) > 0.01)
    throw Error('Stand area disagrees with its inventory cells. Check the boundary.')
  return joined
}

// Area-weighted Ward merges with a shared edge, never just a point. Disconnected fragments remain separate.
export function cluster<T extends Unit>(units: T[], min: number, max: number) {
  const species = Array.from(new Set(units.flatMap((c) => Object.keys(c.mix))))
  const edgeMap = new Map<string, number>()
  const groups = units
    .filter((c) => c.summary)
    .map((c) => ({
      cells: [c],
      adj: new Set<number>(),
      mass: area(c.shape) / 10000,
      vector: [
        ...species.map((k) => (c.mix[k] ?? 0) / 100),
        c.summary!.values.sph / 1000,
        (c.summary!.values.top ?? 0) / 25,
      ],
    }))
  groups.forEach((g, i) => {
    for (const key of edges(g.cells[0].shape)) {
      const j = edgeMap.get(key)
      if (j !== undefined) {
        g.adj.add(j)
        groups[j].adj.add(i)
      } else edgeMap.set(key, i)
    }
  })
  for (;;) {
    let best = Infinity,
      from = -1,
      to = -1
    groups.forEach((g, i) => {
      for (const j of g.adj) {
        if (i >= j) continue
        const h = groups[j],
          m = g.mass + h.mass
        if (m > max + 1e-8 || Math.min(g.mass, h.mass) >= min) continue
        const cost = ((g.mass * h.mass) / m) * g.vector.reduce((s, v, k) => s + (v - h.vector[k]) ** 2, 0)
        if (cost < best) {
          from = i
          to = j
          best = cost
        }
      }
    })
    if (from < 0) break
    const a = groups[from],
      b = groups[to]
    a.vector = a.vector.map((v, i) => (v * a.mass + b.vector[i] * b.mass) / (a.mass + b.mass))
    a.mass += b.mass
    a.cells.push(...b.cells)
    a.adj.delete(to)
    for (const j of b.adj)
      if (j !== from) {
        groups[j].adj.delete(to)
        groups[j].adj.add(from)
        a.adj.add(j)
      }
    b.adj.clear()
    b.cells = []
  }
  return groups
    .filter((g) => g.cells.length)
    .map(({ cells }, i) => {
      const id = 'S' + String(i + 1).padStart(3, '0')
      for (const c of cells) c.stand = id
      return { id, cells, shape: standShape(cells) }
    })
}
