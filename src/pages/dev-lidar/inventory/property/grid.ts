import clip, { type MultiPolygon, type Polygon, type Pair } from 'polygon-clipping'
import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { InventoryPolygon } from '../geometry'

export type XY = Pair
export type Shape = MultiPolygon
export type Box = [number, number, number, number]
export type Mix = Record<string, number>
export interface Stand {
  id: string
  polygons: Shape
  zone: string | null
  mix: Mix
  year: number | null
  age: number | null
  height: number | null
  closure: number | null
  basal: number | null
  live: number | null
  dead: number | null
  biomass: number | null
}
export interface Frame {
  x: number
  y: number
  width: number
  height: number
}
export interface Surface extends Frame {
  echoes?: import('./recovery').Echoes
  canopy: Float32Array
  ground?: Float32Array
  stands: Stand[]
  sources: string[]
  estimated: boolean
}
export const examples = [
  { value: 'quesnel', label: 'Quesnel · SBS · 2024', x: 1213962, y: 892019 },
  { value: 'thompson', label: 'Thompson · 2024–25', x: 1395149, y: 699692 },
  { value: 'omineca', label: 'Omineca · 2025', x: 1087575, y: 1161622 },
] as const
export type Example = (typeof examples)[number]
export const rectangle = (w: number, s: number, e: number, n: number): Shape => [
  [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ],
]
export const exampleShape = ({ x, y }: Example) => rectangle(x - 150, y - 150, x + 150, y + 150)
export const lonLat = (shape: Shape): Shape => shape.map((p) => p.map((r) => r.map(([x, y]) => albersToLngLat(x, y))))
export function projected({ geometry: g }: InventoryPolygon): Shape {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
  return clip.union(polys.map((p) => p.map((r) => r.map(([x, y]) => lngLatToAlbers(x, y)))))
}
export function bounds(polys: Shape): Box {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const p of polys)
    for (const [x, y] of p[0]) {
      b[0] = Math.min(b[0], x)
      b[1] = Math.min(b[1], y)
      b[2] = Math.max(b[2], x)
      b[3] = Math.max(b[3], y)
    }
  return b
}
export function frame(shape: Shape): Frame {
  const [w, s, e, n] = bounds(shape)
  const x = Math.floor(w) - 30,
    y = Math.ceil(n) + 30,
    width = Math.ceil(e) + 30 - x,
    height = y - Math.floor(s) + 30
  if (!(width > 60 && height > 60) || width * height > 1_600_000 || Math.max(width, height) > 5000)
    throw Error('Choose a smaller block. The buffered rectangle must fit 160 ha and 5 km per side.')
  const ll = bounds(lonLat(shape))
  if (ll[0] < -140 || ll[2] > -113 || ll[1] < 48 || ll[3] > 60.1) throw Error('Use a property in British Columbia.')
  return { x, y, width, height }
}
export function area(polys: Shape) {
  let m2 = 0
  for (const p of polys)
    p.forEach((r, k) => {
      const [x, y] = r[0]
      let a = 0
      for (let i = 1; i < r.length; i++) a += (r[i - 1][0] - x) * (r[i][1] - y) - (r[i][0] - x) * (r[i - 1][1] - y)
      m2 += ((k ? -1 : 1) * Math.abs(a)) / 2
    })
  return m2
}
export function inside(p: Polygon, x: number, y: number) {
  let yes = false
  for (const ring of p)
    for (let i = 1; i < ring.length; i++) {
      const [a, b] = ring[i - 1],
        [c, d] = ring[i]
      if (b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b)) yes = !yes
    }
  return yes
}
export function pixels(poly: Polygon, s: Frame, visit: (i: number, x: number, y: number) => void) {
  const [w, b, e, t] = bounds([poly])
  for (let y = Math.floor(b) + 0.5; y < t; y++)
    for (let x = Math.floor(w) + 0.5; x < e; x++) {
      if (!inside(poly, x, y)) continue
      visit(
        x < s.x || x >= s.x + s.width || y >= s.y || y < s.y - s.height
          ? -1
          : (s.y - y - 0.5) * s.width + x - s.x - 0.5,
        x,
        y,
      )
    }
}
// Shared integer lattice, with one rounding step for the same vertex in neighbouring cells.
const a = Math.sqrt(800 / (3 * Math.sqrt(3))) / 2,
  b = a * Math.sqrt(3)
export function* grid(shape: Shape, squares = false) {
  const [w, s, e, n] = bounds(shape),
    dx = squares ? 20 : 3 * a,
    dy = squares ? 20 : 2 * b
  for (let q = Math.floor(w / dx) - 1; q <= Math.ceil(e / dx) + 1; q++) {
    const offset = squares ? 0 : q / 2
    for (let r = Math.floor(s / dy - offset) - 1; r <= Math.ceil(n / dy - offset) + 1; r++) {
      const poly: Polygon = squares
        ? rectangle(20 * q, 20 * r, 20 * q + 20, 20 * r + 20)[0]
        : [
            [
              [2, 0],
              [1, 1],
              [-1, 1],
              [-2, 0],
              [-1, -1],
              [1, -1],
              [2, 0],
            ].map(([i, j]): XY => [+((3 * q + i) * a).toFixed(6), +((2 * r + q + j) * b).toFixed(6)]),
          ]
      const parts = clip.intersection(shape, poly)
      for (const piece of parts) if (area([piece]) > 1e-6) yield { q, r, poly, piece }
    }
  }
}
export function unpack(
  input: Omit<Surface, 'canopy' | 'ground' | 'estimated'> & { ground: number[]; canopy: number[] },
): Surface {
  const metres = (values: number[]) => Float32Array.from(values, (v) => (v === -999999 ? NaN : v / 100))
  return { ...input, ground: metres(input.ground), canopy: metres(input.canopy), estimated: false }
}
