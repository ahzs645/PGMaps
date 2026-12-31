/**
 * The campus from above as lines: its buildings, kerbs, parking stalls, tree lines and names. Traced from
 * UNBC's campus and parking maps and set on the ground (`docs/indoor-maps.md`, "Campus drawing"). No DOM.
 */
import type { Point } from '@/lib/mapSheet/drawOps'

/** x, y, x, y… in tenths of a metre east and north of the origin. */
type Flat = readonly number[]
export interface CampusSitePacket {
  format: 'campus-site'
  version: 1
  /** Longitude and latitude. */
  origin: [number, number]
  /** Metres in a degree of longitude and of latitude there. */
  metres: [number, number]
  /** Metres in one step of the numbers. */
  unit: number
  sources: string[]
  /** Each building's parts, and each part's outline before its holes. */
  buildings: { id: string; rings: Flat[][] }[]
  edges: Flat[]
  /**
   * `unpainted` are the lines, by their place in the list, that nobody painted: the edge of a stall where a curb
   * runs along it. They count the stalls and are not drawn. `kerbs` are the islands, on the line of their curb in
   * `campus-curbs.json`, for the count and for the printed map.
   * `hatched` is ground between the stalls painted with stripes, where nobody parks, four corners or more, and
   * `yellow` which of them are painted yellow. `notStalls` are gaps between two lines that are no stall (a ramp in
   * the kerb), `alsoStalls` stalls with a line on one side only, each by its middle.
   */
  stalls: {
    lot: string
    lines: Flat[]
    unpainted?: number[]
    area: Flat
    kerbs: Flat[]
    hatched?: Flat[]
    yellow?: number[]
    notStalls?: Flat
    alsoStalls?: Flat
  }[]
  woods: Flat[]
  /** Painted on the roads. */
  arrows: Flat[]
  labels: { rows: string[]; at: Flat; angle: number; tone: 'number' | 'name' | 'road'; lot?: string }[]
}
/** The same with its points in metres, x east and y north. */
export interface CampusSite {
  origin: Point
  metres: Point
  buildings: { id: string; parts: Point[][][] }[]
  edges: Point[][]
  lots: {
    id: string
    name: string
    lines: Point[][]
    unpainted: number[]
    area: Point[]
    kerbs: Point[][]
    hatched: Point[][]
    yellow: number[]
    notStalls: Point[]
    alsoStalls: Point[]
  }[]
  woods: Point[][]
  arrows: Point[][]
  /** `angle` is counter-clockwise on a page with north to the right, as UNBC prints its map. */
  labels: { rows: string[]; at: Point; angle: number; tone: 'number' | 'name' | 'road'; lot?: string }[]
}

/** As people call them. */
export const lotNames: Record<string, string> = {
  A: 'Parking Lot A',
  B: 'Parking Lot B',
  C: 'Parking Lot C',
  Childcare: 'Childcare Centre parking',
  Courtesy: 'Courtesy parking by the Library',
  '03': 'Parking by McCaffray Hall',
  '10': 'Parking at the Building 10 loop',
  Lab: 'Lab Parking',
  Library: 'Parking by the library',
  Neyoh: 'Ring Road parking near Neyoh',
  Plant: 'Parking by the Power Plant',
  Residence: 'Residence Parking Lot',
  Residences: 'Residence Court parking',
  South: 'Sport Centre south parking',
  West: 'Sport Centre west parking',
}

export function readCampusSite(packet: unknown): CampusSite {
  const site = packet as CampusSitePacket
  if (site?.format !== 'campus-site' || site.version !== 1) throw Error('The campus drawing could not be read.')
  const points = (flat: Flat) =>
    Array.from({ length: flat.length >> 1 }, (_, i): Point => [flat[2 * i] * site.unit, flat[2 * i + 1] * site.unit])
  return {
    origin: site.origin,
    metres: site.metres,
    buildings: site.buildings.map(({ id, rings }) => ({ id, parts: rings.map((part) => part.map(points)) })),
    edges: site.edges.map(points),
    lots: site.stalls.map(
      ({ lot, lines, unpainted = [], area, kerbs, hatched = [], yellow = [], notStalls = [], alsoStalls = [] }) => ({
        id: lot,
        name: lotNames[lot] ?? 'Parking ' + lot,
        lines: lines.map(points),
        unpainted,
        area: points(area),
        kerbs: kerbs.map(points),
        hatched: hatched.map(points),
        yellow,
        notStalls: points(notStalls),
        alsoStalls: points(alsoStalls),
      }),
    ),
    woods: site.woods.map(points),
    arrows: site.arrows.map(points),
    labels: site.labels.map((label) => ({ ...label, at: points(label.at)[0] })),
  }
}

/** Longitude and latitude of a point in the drawing's metres. */
export const siteToMap = ({ origin, metres }: Pick<CampusSite, 'origin' | 'metres'>, [x, y]: Point): Point => [
  origin[0] + x / metres[0],
  origin[1] + y / metres[1],
]
export const mapToSite = ({ origin, metres }: Pick<CampusSite, 'origin' | 'metres'>, [lng, lat]: Point): Point => [
  (lng - origin[0]) * metres[0],
  (lat - origin[1]) * metres[1],
]

/** The outlines of the buildings by longitude and latitude, for a map from above. */
export const buildingShapes = (
  site: Pick<CampusSite, 'origin' | 'metres' | 'buildings'>,
): GeoJSON.FeatureCollection<GeoJSON.MultiPolygon, { id: string }> => ({
  type: 'FeatureCollection',
  features: site.buildings.map(({ id, parts }) => ({
    type: 'Feature',
    properties: { id },
    geometry: {
      type: 'MultiPolygon',
      coordinates: parts.map((part) => part.map((ring) => ring.map((at) => siteToMap(site, at)))),
    },
  })),
})

/** Metres between two painted stripes. */
const STRIPE = 0.7
/** The outline and the slanting stripes of ground where nobody parks, its corners in order round it. */
export function hatchLines(ring: readonly Point[]): Point[][] {
  const [[ax, ay], [bx, by]] = ring
  const length = Math.hypot(bx - ax, by - ay)
  const [ux, uy] = [(bx - ax) / length, (by - ay) / length]
  // Halfway between the first side and straight across it.
  const across = ([x, y]: Point) => ((x - ax) * (ux + uy) + (y - ay) * (uy - ux)) / Math.SQRT2
  const reach = ring.map(across)
  const stripes: Point[][] = []
  for (let at = Math.min(...reach) + STRIPE; at < Math.max(...reach) - STRIPE / 3; at += STRIPE) {
    const ends = ring.flatMap((from, i): Point[] => {
      const to = ring[(i + 1) % ring.length]
      const [d, e] = [reach[i] - at, reach[(i + 1) % ring.length] - at]
      return d < 0 === e < 0
        ? []
        : [[from[0] + ((to[0] - from[0]) * d) / (d - e), from[1] + ((to[1] - from[1]) * d) / (d - e)]]
    })
    if (ends.length === 2) stripes.push(ends)
  }
  return [[...ring, ring[0]], ...stripes]
}

/** Every lot's painted lines and stripes. Its curbs are drawn by `curbPieces.ts`. */
export const stallLines = (
  site: CampusSite,
  /** Lots to leave out, by id. */
  without?: ReadonlySet<string>,
): GeoJSON.FeatureCollection<GeoJSON.MultiLineString, { lot: string; yellow: boolean }> => ({
  type: 'FeatureCollection',
  features: site.lots
    .filter(({ id }) => !without?.has(id))
    .flatMap(({ id, name, lines, unpainted, hatched, yellow }) => {
      const stripes = (isYellow: boolean) =>
        hatched.filter((_, i) => yellow.includes(i) === isYellow).flatMap((patch) => hatchLines(patch))
      const feature = (isYellow: boolean, drawn: Point[][]) => ({
        type: 'Feature' as const,
        id: isYellow ? id + '-yellow' : id,
        properties: { lot: name, yellow: isYellow },
        geometry: {
          type: 'MultiLineString' as const,
          coordinates: drawn.map((line) => line.map((point) => siteToMap(site, point))),
        },
      })
      const own = feature(false, [...lines.filter((_, i) => !unpainted.includes(i)), ...stripes(false)])
      return yellow.length ? [own, feature(true, stripes(true))] : [own]
    }),
})
