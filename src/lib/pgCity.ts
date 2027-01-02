/** The City sheet's shape and its local metres. `pgCitySheet.ts` downloads it. Pure; no DOM or network. */

/** Metres east and south of the sheet's origin. */
type XY = [east: number, south: number]

/** At this scale the city's local tangent plane is enough. Keep these factors with the scene compiler. */
export const DEGREE = [65707.719203, 111303.437026] as const
export const toGeo = ([east, south]: XY, origin: XY): XY => [
  origin[0] + east / DEGREE[0],
  origin[1] - south / DEGREE[1],
]
export const fromGeo = ([lon, lat]: XY, origin: XY): XY => [
  (lon - origin[0]) * DEGREE[0],
  (origin[1] - lat) * DEGREE[1],
]

/** The parts of the sheet other tools may use. Parcel years stay out: see `docs/agent-rules`. */
export interface CitySheet {
  asOf: string
  origin: XY
  buildings: {
    id: number
    rings: XY[][]
    name: string
    kind: string
    height: number | null
    ground: number | null
  }[]
  zones: { code: string; rings: XY[][] }[]
}

/** Outlines of the sheet whose box meets `bounds` (west, south, east, north), in longitude and latitude. */
export function outlinesIn<T extends { rings: XY[][] }>(
  items: readonly T[],
  origin: XY,
  [west, south, east, north]: readonly [number, number, number, number],
) {
  const [x0, y0] = fromGeo([west, north], origin)
  const [x1, y1] = fromGeo([east, south], origin)
  return items
    .filter(({ rings: [outer] }) => {
      const xs = outer.map(([x]) => x)
      const ys = outer.map(([, y]) => y)
      return Math.min(...xs) < x1 && Math.max(...xs) > x0 && Math.min(...ys) < y1 && Math.max(...ys) > y0
    })
    .map((item) => ({
      item,
      geometry: {
        type: 'Polygon' as const,
        coordinates: item.rings.map((ring) => ring.map((point) => toGeo(point, origin))),
      },
    }))
}
