/**
 * What OpenStreetMap has where a map is looking, in squares (docs/openstreetmap-live.md). They come with a trip's zip
 * or are fetched when somebody asks for a place, and are kept from then on. Pure and DOM-free.
 */
export type SquareKind = 'rail' | 'bus' | 'place'

/** `size` is the side of a square in degrees, `zoom` the least one it is read at. */
export const SQUARES: Record<SquareKind, { size: number; zoom: number }> = {
  rail: { size: 0.25, zoom: 10 },
  bus: { size: 0.1, zoom: 12.5 },
  place: { size: 0.1, zoom: 11 },
}
/** The most squares one view asks for, nearest to its middle first. */
export const MAX_VIEW_SQUARES = 9

export interface SquareAt {
  kind: SquareKind
  x: number
  y: number
}
export const squareKey = ({ kind, x, y }: SquareAt) => `${kind}/${x}/${y}`

export interface ViewBox {
  west: number
  south: number
  east: number
  north: number
  zoom: number
}

/** The squares a view needs, nearest to its middle first. None when it is too far out. */
export function squaresInView(kind: SquareKind, { west, south, east, north, zoom }: ViewBox): SquareAt[] {
  const { size, zoom: least } = SQUARES[kind]
  if (zoom < least) return []
  const middle = [(west + east) / 2 / size - 0.5, (south + north) / 2 / size - 0.5]
  const squares: (SquareAt & { far: number })[] = []
  for (let x = Math.floor(west / size); x * size < east; x++)
    for (let y = Math.floor(south / size); y * size < north; y++)
      squares.push({ kind, x, y, far: Math.hypot(x - middle[0], y - middle[1]) })
  return squares
    .sort((a, b) => a.far - b.far)
    .slice(0, MAX_VIEW_SQUARES)
    .map(({ kind, x, y }) => ({ kind, x, y }))
}

/** South, west, north, east, as Overpass takes them. */
export const squareBox = ({ kind, x, y }: SquareAt) =>
  [y, x, y + 1, x + 1].map((n) => (n * SQUARES[kind].size).toFixed(2)).join(',')

/** The square of a kind that a point is in. */
export const squareAt = (kind: SquareKind, [lng, lat]: readonly [number, number]): SquareAt => ({
  kind,
  x: Math.floor(lng / SQUARES[kind].size),
  y: Math.floor(lat / SQUARES[kind].size),
})

/** The parts of the world the server keeps apart, by west, south, east and north. The first that fits; else Europe. */
const PARTS: [part: string, ...box: [number, number, number, number]][] = [
  ['-na', -180, 24, -25, 90],
  ['-na', -180, 14.5, -92, 24],
  ['-sa', -77.3, -90, -25, 12.6],
  ['-ca', -92, 7.2, -55, 24],
  ['-sa', -120, -90, -25, 7.2],
  ['-oc', 110, -90, 180, -10],
  ['-oc', 141, -10, 180, 0],
  ['-af', -26, -90, 52, 12.5],
  ['-af', -26, 12.5, 34.3, 33.5],
  ['-af', 34.3, 12.5, 41.5, 18],
  ['-af', -26, 33.5, 0, 35.95],
  ['-af', 0, 33.5, 11.6, 37.4],
  ['-as', 34.2, -10, 180, 36],
  ['-as', 44.8, 36, 60, 43],
  ['-as', 60, 36, 180, 90],
]

/** Who answers for a square: one host, with a database for each part of the world. */
export function serverOf({ kind, x, y }: SquareAt): string {
  const { size } = SQUARES[kind]
  const [lng, lat] = [(x + 0.5) * size, (y + 0.5) * size]
  const [part] = PARTS.find(([, w, s, e, n]) => lng >= w && lng < e && lat >= s && lat < n) ?? ['']
  return `https://ovp.dresel.systems/api${part}/interpreter`
}

/** The elements of an answer. Throws when Overpass says that it gave up. */
export function elementsOf(answer: unknown): Record<string, unknown>[] {
  const { elements, remark } = (answer ?? {}) as Record<string, unknown>
  if (!Array.isArray(elements) || (typeof remark === 'string' && /error/i.test(remark)))
    throw Error('OpenStreetMap did not answer in full.')
  return elements.filter((element) => typeof element === 'object' && element !== null)
}
