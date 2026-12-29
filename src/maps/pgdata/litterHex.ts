import { litterWeight, type LitterTags } from './litterStyle'

/** The hexagon view of litter reports, drawn the same way by the web map and PGMaps Field. */
type LitterPoint = {
  geometry: { coordinates: GeoJSON.Position }
  properties: Pick<LitterTags, 'categoryNames'> & Partial<LitterTags>
}
export type LitterHexes = GeoJSON.FeatureCollection<
  GeoJSON.Polygon,
  { id: string; recordCount: number; litterCount: number }
>

/** Hex fill stops, low to high. The layer and its legend both read this so they cannot drift. */
export const HEX_COUNT_RAMP = ['#fef3c7', '#fb923c', '#dc2626'] as const
export const HEX_SIZE_M = 350
export const HEX_LINE = { color: '#991b1b', width: 0.45 } as const

/** The corner the grid is counted from. Fixed, so new reports and either client keep the same hexagons. */
const GRID = { west: -122.89948775254892, south: 53.81259985505991, latitude: 53.92714874025681 }
const METRES_PER_LAT = 110_540
const METRES_PER_LNG = 111_320 * Math.cos((GRID.latitude * Math.PI) / 180)

export function hexSizeForZoom(zoom: number, baseSizeM = HEX_SIZE_M): number {
  if (zoom < 10) return Math.max(baseSizeM * 2.4, 800)
  if (zoom < 11) return Math.max(baseSizeM * 1.8, 650)
  if (zoom < 12) return Math.max(baseSizeM * 1.35, 475)
  if (zoom < 13) return baseSizeM
  if (zoom < 14) return Math.max(baseSizeM * 0.65, 225)
  if (zoom < 15) return Math.max(baseSizeM * 0.34, 120)
  if (zoom < 16) return Math.max(baseSizeM * 0.22, 75)
  if (zoom < 17) return Math.max(baseSizeM * 0.16, 55)
  return Math.max(baseSizeM * 0.12, 40)
}

export function hexOpacityForZoom(zoom: number): number {
  if (zoom < 11) return 0.84
  if (zoom < 12.5) return 0.66
  if (zoom < 13.5) return 0.5
  if (zoom < 14.5) return 0.32
  return 0.16
}

export function hexLineOpacityForZoom(zoom: number): number {
  if (zoom < 12.5) return 0.46
  if (zoom < 14) return 0.3
  return 0.16
}

/** The count that reaches the top colour: the 90th percentile, so one busy hexagon does not pale the rest. */
function hexScaleMax(hexes: LitterHexes): number {
  const counts = hexes.features.map((feature) => feature.properties.litterCount).sort((a, b) => a - b)
  if (!counts.length) return 10
  return Math.max(10, counts[Math.min(counts.length - 1, Math.floor(counts.length * 0.9))])
}

export function hexFillColor(hexes: LitterHexes) {
  const max = hexScaleMax(hexes)
  return [
    'interpolate',
    ['linear'],
    ['coalesce', ['to-number', ['get', 'litterCount']], 0],
    0,
    HEX_COUNT_RAMP[0],
    max * 0.35,
    HEX_COUNT_RAMP[1],
    max,
    HEX_COUNT_RAMP[2],
  ] satisfies unknown[]
}

function hexagon(x: number, y: number, radius: number): GeoJSON.Polygon {
  const ring: GeoJSON.Position[] = []
  for (let index = 0; index < 6; index += 1) {
    const angle = (Math.PI / 180) * (60 * index - 30)
    ring.push([(x + radius * Math.cos(angle)) / METRES_PER_LNG, (y + radius * Math.sin(angle)) / METRES_PER_LAT])
  }
  ring.push(ring[0])
  return { type: 'Polygon', coordinates: [ring] }
}

/** Items counted in hexagons of `sizeM` from centre to corner. Only hexagons holding a report are made. */
export function buildLitterHexes(points: readonly LitterPoint[], sizeM: number): LitterHexes {
  const dx = Math.sqrt(3) * sizeM
  const dy = 1.5 * sizeM
  const startX = GRID.west * METRES_PER_LNG - dx
  const startY = GRID.south * METRES_PER_LAT - sizeM
  const shift = (row: number) => (row % 2 ? dx / 2 : 0)
  const cells = new Map<string, { x: number; y: number; row: number; col: number; records: number; items: number }>()
  for (const point of points) {
    const x = point.geometry.coordinates[0] * METRES_PER_LNG
    const y = point.geometry.coordinates[1] * METRES_PER_LAT
    // A point lies in the hexagon with the nearest centre, which is in one of the two rows around it.
    const below = Math.floor((y - startY) / dy)
    let nearest = { row: 0, col: 0, x: 0, y: 0, distance: Infinity }
    for (const row of [below, below + 1]) {
      const col = Math.round((x - startX - shift(row)) / dx)
      const centre = { x: startX + shift(row) + col * dx, y: startY + row * dy }
      const distance = (x - centre.x) ** 2 + (y - centre.y) ** 2
      if (distance < nearest.distance) nearest = { row, col, ...centre, distance }
    }
    const { row, col } = nearest
    const id = `hex-${row}-${col}`
    const cell = cells.get(id) ?? { x: nearest.x, y: nearest.y, row, col, records: 0, items: 0 }
    cell.records += 1
    cell.items += litterWeight(point)
    cells.set(id, cell)
  }
  return {
    type: 'FeatureCollection',
    features: [...cells]
      .sort(([, a], [, b]) => a.row - b.row || a.col - b.col)
      .map(([id, cell]) => ({
        type: 'Feature',
        geometry: hexagon(cell.x, cell.y, sizeM),
        properties: { id, recordCount: cell.records, litterCount: cell.items },
      })),
  }
}
