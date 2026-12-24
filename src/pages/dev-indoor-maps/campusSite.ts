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
  stalls: { lot: string; lines: Flat[]; area: Flat; kerbs: Flat[] }[]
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
  lots: { id: string; name: string; lines: Point[][]; area: Point[]; kerbs: Point[][] }[]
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
  '03': 'Parking by McCaffray Hall',
  Lab: 'Lab Parking',
  Library: 'Parking by the library',
  Residence: 'Residence Parking Lot',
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
    lots: site.stalls.map(({ lot, lines, area, kerbs }) => ({
      id: lot,
      name: lotNames[lot] ?? 'Parking ' + lot,
      lines: lines.map(points),
      area: points(area),
      kerbs: kerbs.map(points),
    })),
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
