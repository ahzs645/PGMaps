import { cumulativeMetres, pointAtMetres } from '@/lib/routeTools/geometry'
import type { Annotation, Position } from './types'

/** Points the glowing outline is drawn through each frame: plenty for a shape on one screen. */
const MAX_POINTS = 500
/** An outline shorter than this share of the longest is an islet: it appears whole, without a head. */
const MAIN_SHARE = 0.3
/** An archipelago gets this many heads, not one an island. */
const MAX_HEADS = 3

export interface TracePath {
  points: Position[]
  cumulative: number[]
  colour: string
  dashed: boolean
  /** Traced by a glowing head; the small ones simply fade in. */
  main: boolean
}

/** Every `step`th vertex and always the last, so no ring is left open. */
function thin(points: Position[]): Position[] {
  const step = Math.ceil(points.length / MAX_POINTS)
  return step < 2 ? points : points.filter((_, index) => index % step === 0 || index === points.length - 1)
}

function outlines(geometry: GeoJSON.Geometry): Position[][] {
  switch (geometry.type) {
    case 'LineString':
      return [geometry.coordinates as Position[]]
    case 'MultiLineString':
      return geometry.coordinates as Position[][]
    case 'Polygon':
      return [geometry.coordinates[0] as Position[]]
    case 'MultiPolygon':
      return geometry.coordinates.map((polygon) => polygon[0] as Position[])
    default:
      return []
  }
}

/** The lines an annotation is drawn with, the main ones marked for a head. */
export function tracePaths(annotation: Annotation): TracePath[] {
  const paths = outlines(annotation.geometry)
    .filter((points) => points?.length > 1)
    .map((points) => {
      const line = thin(points)
      return { points: line, cumulative: cumulativeMetres(line) }
    })
  const lengths = paths.map(({ cumulative }) => cumulative[cumulative.length - 1]).sort((a, b) => b - a)
  const least = Math.max((lengths[0] ?? 0) * MAIN_SHARE, lengths[MAX_HEADS - 1] ?? 0)
  return paths.map((path) => ({
    ...path,
    colour: annotation.colour,
    dashed: annotation.dashed ?? false,
    main: path.cumulative[path.cumulative.length - 1] >= least,
  }))
}

/** The stretch of a path between two shares of its length (0 to 1), with its cut ends. */
export function pathBetween({ points, cumulative }: TracePath, from: number, to: number): Position[] {
  const total = cumulative[cumulative.length - 1]
  const [start, end] = [Math.max(0, from) * total, Math.min(1, to) * total]
  if (!(end > start)) return []
  return [
    pointAtMetres(points, cumulative, start),
    ...points.filter((_, index) => cumulative[index] > start && cumulative[index] < end),
    pointAtMetres(points, cumulative, end),
  ]
}

/** Slow away, slow in. */
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * Math.min(1, t) + 2) ** 3 / 2)
