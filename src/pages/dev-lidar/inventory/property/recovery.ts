import { bounds, inside, type Surface, type XY } from './grid'
import type { Cell } from './inventory'

export const searches = {
  fine: 'Fine peaks · 2 m',
  combined: 'Fine and lower peaks · 2 m',
  lower: 'Lower layers · 2 m',
  relaxed: 'Wider search · 1.5 m',
  shoulders: 'Canopy shoulders · 2 m',
}
export type Search = keyof typeof searches
export type Echoes = { url: string; returns: number; peaks: [number, number, number, number, number][] }
export type Candidate = {
  key: string
  xy: XY
  h: number
  cell: string
  evidence: 'Fine peak' | 'Lower layer' | 'Shoulder'
  support: number
  above: number
}
type Review = Partial<Record<Search, Candidate[]>>
export const availableSearch = (result: Review, preferred: Search = 'fine'): Search =>
  result[preferred] ? preferred : 'shoulders'
export const headroom = (cell: Cell) => Math.max(0, (cell.summary?.values.stems ?? 0) - cell.trees.length)

function bucket(x: number, y: number) {
  return x + ':' + y
}
function nearbyCells(cells: Cell[]) {
  const bins = new Map<string, Cell[]>()
  for (const cell of cells) {
    if (headroom(cell) < 1) continue
    const [w, s, e, n] = bounds(cell.shape)
    for (let i = Math.floor(w / 20); i <= Math.floor(e / 20); i++)
      for (let j = Math.floor(s / 20); j <= Math.floor(n / 20); j++) {
        const k = bucket(i, j)
        const bin = bins.get(k) ?? []
        bin.push(cell)
        bins.set(k, bin)
      }
  }
  return ([x, y]: XY) =>
    bins.get(bucket(Math.floor(x / 20), Math.floor(y / 20)))?.find((c) => c.shape.some((p) => inside(p, x, y)))
}
// The count model supplies a ceiling only. A coordinate must have independent
// evidence. The exclusion index crosses cell edges, including polygon holes.
function separate(original: XY[], pool: Candidate[], cells: Cell[], spacing: number) {
  const bins = new Map<string, XY[]>()
  function add(p: XY) {
    const k = bucket(Math.floor(p[0] / 2), Math.floor(p[1] / 2))
    const list = bins.get(k) ?? []
    list.push(p)
    bins.set(k, list)
  }
  for (const xy of original) add(xy)
  function close([x, y]: XY) {
    const i = Math.floor(x / 2),
      j = Math.floor(y / 2)
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++)
        if (bins.get(bucket(a, b))?.some(([u, v]) => (x - u) ** 2 + (y - v) ** 2 < spacing ** 2)) return true
    return false
  }
  const limits = new Map(cells.map((c) => [c.id, Math.floor(headroom(c))]))
  const result: Candidate[] = []
  for (const p of pool) {
    const n = limits.get(p.cell) ?? 0
    if (n < 1 || close(p.xy)) continue
    limits.set(p.cell, n - 1)
    add(p.xy)
    result.push(p)
  }
  return result
}

export function recover(s: Surface, cells: Cell[], first: Iterable<number>): Review {
  if (s.estimated) return {}
  const { width: w, canopy: z } = s
  const point = (i: number): XY => [s.x + (i % w) + 0.5, s.y - Math.floor(i / w) - 0.5]
  const original = Array.from(first, point)
  const locate = nearbyCells(cells)
  const shoulders: Candidate[] = []
  const offsets = [1, w, w - 1, w + 1]
  for (let i = w + 1; i < z.length - w - 1; i++) {
    const h = z[i]
    if (!(h > 10) || i % w === 0 || i % w === w - 1) continue
    let axes = 0,
      lower = 0
    for (const d of offsets) {
      const a = z[i + d],
        b = z[i - d]
      if (!Number.isFinite(a + b)) {
        axes = 0
        break
      }
      if (h - Math.max(a, b) >= 0.5) axes++
      lower += Number(h > a) + Number(h > b)
    }
    if (axes < 2 || lower < 6) continue
    const xy = point(i),
      cell = locate(xy)
    if (cell) shoulders.push({ key: 'RS' + i, xy, h, cell: cell.id, evidence: 'Shoulder', support: lower, above: 0 })
  }
  const rank = (a: Candidate, b: Candidate) => b.support - a.support || b.h - a.h
  const out: Review = { shoulders: separate(original, shoulders.sort(rank), cells, 2) }
  if (!s.echoes) return out
  const all: Candidate[] = []
  s.echoes.peaks.forEach(([x, y, height, support, above], i) => {
    const xy: XY = [s.x + s.width / 2 + x / 100, s.y - s.height / 2 + y / 100]
    const cell = locate(xy)
    const pixel = Math.floor(s.y - xy[1]) * w + Math.floor(xy[0] - s.x)
    if (!cell || height <= 1000 || !Number.isFinite(z[pixel])) return
    all.push({
      key: 'RP' + i,
      xy,
      h: height / 100,
      cell: cell.id,
      evidence: above ? 'Lower layer' : 'Fine peak',
      support,
      above,
    })
  })
  all.sort(rank)
  const strong = all.filter((p) => p.support >= 5)
  const fine = strong.filter((p) => !p.above),
    lower = strong.filter((p) => p.above)
  out.fine = separate(original, fine, cells, 2)
  out.lower = separate(original, lower, cells, 2)
  out.combined = separate(original, [...fine, ...lower], cells, 2)
  out.relaxed = separate(original, all, cells, 1.5)
  return out
}
