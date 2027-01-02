/**
 * Drawing a shape on a map by clicking its vertices: the rules behind `/dev/interact`'s measure
 * tool, shared so every page that measures or asks for a drawn polygon reads the same.
 *
 * - A polygon closes on a click on its first vertex (within `CLOSE_SNAP_PX`), a double-click, or
 *   Finish, once it has three points.
 * - A line finishes on a double-click or Finish once it has two.
 * - A circle takes its centre, then a point on its edge.
 * - Undo takes the last point back (reopening a finished shape) and Redo returns it; a new point
 *   clears what Redo would return.
 *
 * A 3D scene draws with the same rules on `[x, y, z]` points in metres, and adds two shapes that end by
 * themselves: a height between two points and an angle at the second of three (`SceneSketchShape`).
 *
 * DOM-free: `map-sketch.tsx` is the map side.
 */
import area from '@turf/area'
import {
  circleCoordinates,
  circleMeasurementStats,
  closeRing as closeMeasurementRing,
  lineLengthKm,
} from '@pgmaps/geo-toolkit/calculations/measurement'
import { distanceKm } from '@/lib/geo'
import { formatNumber, formatSquareKm } from '@/lib/format'

export type LngLat = [number, number]
export type SketchShape = 'polygon' | 'line' | 'circle'
/** What can be drawn through a cloud of points, where each has its own height. */
export type SceneSketchShape = 'line' | 'polygon' | 'height' | 'angle'
export type SketchMode = 'idle' | 'drawing' | 'complete'
type AnyShape = SketchShape | SceneSketchShape

/** The measure tools' orange, as on `/dev/interact`. */
export const SKETCH_COLOR = '#ea580c'

export interface SketchState<P extends number[] = LngLat, S extends AnyShape = SketchShape> {
  mode: SketchMode
  shape: S
  points: P[]
  /** Points Undo took back, most recent first. */
  redo: P[]
}

export type SketchAction<P extends number[] = LngLat, S extends AnyShape = SketchShape> =
  | { type: 'start'; shape: S; points?: P[] }
  | { type: 'add'; point: P }
  | { type: 'finish' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'clear' }
  /** Moves a circle's edge, on a phone's drag handle; it finishes the circle. */
  | { type: 'radius'; point: P }

/** A click this close to the first vertex, in screen pixels, closes the polygon. */
export const CLOSE_SNAP_PX = 18

export const IDLE_SKETCH: SketchState = { mode: 'idle', shape: 'polygon', points: [], redo: [] }

const EMPTY = <G extends GeoJSON.Geometry>(): GeoJSON.FeatureCollection<G> => ({
  type: 'FeatureCollection',
  features: [],
})

/** Shapes that are finished by their last point, and how many they take. */
const EXACT: Partial<Record<AnyShape, number>> = { circle: 2, height: 2, angle: 3 }

export function minimumSketchPoints(shape: AnyShape): number {
  return EXACT[shape] ?? (shape === 'polygon' ? 3 : 2)
}

export function canFinishSketch(shape: AnyShape, points: readonly unknown[]): boolean {
  return points.length >= minimumSketchPoints(shape)
}

export function appendSketchPoint<P extends number[]>(points: P[], point: P): P[] {
  const last = points.at(-1)
  if (last && last.every((value, i) => value === point[i])) return points
  return [...points, point]
}

/** Omitting the index undoes the last placement. */
export function removeSketchVertex<P extends number[]>(points: P[], vertex = points.length - 1): P[] {
  return points.filter((_, i) => i !== vertex)
}

export function sketchReducer<P extends number[], S extends AnyShape>(
  state: SketchState<P, S>,
  action: SketchAction<P, S>,
): SketchState<P, S> {
  switch (action.type) {
    case 'start':
      return { mode: 'drawing', shape: action.shape, points: action.points ?? [], redo: [] }
    case 'clear':
      return { ...state, mode: 'idle', points: [], redo: [] }
    case 'add': {
      if (state.shape === 'circle') {
        if (state.mode === 'idle') return state
        if (state.points.length === 0) return { ...state, mode: 'drawing', points: [action.point], redo: [] }
        return { ...state, mode: 'complete', points: [state.points[0], action.point], redo: [] }
      }
      if (state.mode !== 'drawing') return state
      const points = appendSketchPoint(state.points, action.point)
      if (points === state.points) return state
      return { ...state, mode: points.length === EXACT[state.shape] ? 'complete' : 'drawing', points, redo: [] }
    }
    case 'radius':
      if (state.shape !== 'circle' || state.points.length === 0) return state
      return { ...state, mode: 'complete', points: [state.points[0], action.point], redo: [] }
    case 'finish':
      if (state.mode !== 'drawing' || !canFinishSketch(state.shape, state.points)) return state
      return { ...state, mode: 'complete', redo: [] }
    case 'undo': {
      if (state.points.length === 0) return state
      const removed = state.points[state.points.length - 1]
      return {
        ...state,
        mode: state.mode === 'complete' ? 'drawing' : state.mode,
        points: removeSketchVertex(state.points),
        redo: [removed, ...state.redo],
      }
    }
    case 'redo': {
      if (state.redo.length === 0 || state.mode !== 'drawing') return state
      const [restored, ...redo] = state.redo
      const points = [...state.points, restored]
      // A circle with its edge back is finished again.
      return { ...state, mode: points.length === EXACT[state.shape] ? 'complete' : 'drawing', points, redo }
    }
  }
}

export function closeRing(points: readonly LngLat[]): LngLat[] {
  return closeMeasurementRing([...points])
}

/** The drawn ring as a GeoJSON polygon, or null below three distinct points. */
export function sketchPolygon(points: readonly LngLat[]): GeoJSON.Polygon | null {
  const ring = closeRing(points)
  if (ring.length < 4) return null
  return { type: 'Polygon', coordinates: [ring] }
}

export { lineLengthKm }

export interface SketchStats {
  /** A line's length, a polygon's perimeter (open while drawing) or a circle's circumference, in km. */
  length: number
  /** Square metres; 0 for a line. */
  area: number
  /** A circle's radius in km. */
  radius?: number
}

/**
 * What the shape measures. A circle reads its edge from `cursor` until the second click, so the
 * readout follows the pointer; a polygon's area is of its points closed back to the first.
 */
export function sketchStats(
  shape: SketchShape,
  points: readonly LngLat[],
  complete: boolean,
  cursor: LngLat | null = null,
): SketchStats | null {
  if (shape === 'circle') {
    const center = points[0] ?? null
    const edge = points[1] ?? cursor
    const stats = circleMeasurementStats(center, edge)
    return stats && { radius: stats.radius, length: stats.perimeter, area: stats.area }
  }
  if (points.length < 2) return null
  if (shape === 'line') return { length: lineLengthKm(points), area: 0 }
  const polygon = sketchPolygon(points)
  return {
    length: lineLengthKm(complete && polygon ? closeRing(points) : points),
    area: polygon ? area({ type: 'Feature', properties: {}, geometry: polygon }) : 0,
  }
}

export interface SketchFeatures {
  fill: GeoJSON.FeatureCollection<GeoJSON.Polygon>
  outline: GeoJSON.FeatureCollection<GeoJSON.LineString>
  /** The rubber band from the last point to the pointer (and back to the first, for a polygon). */
  preview: GeoJSON.FeatureCollection<GeoJSON.LineString>
  circle: GeoJSON.FeatureCollection<GeoJSON.Polygon>
}

export function sketchFeatures(
  shape: SketchShape,
  mode: SketchMode,
  points: readonly LngLat[],
  cursor: LngLat | null,
): SketchFeatures {
  const drawing = mode === 'drawing'
  if (shape === 'circle') {
    const center = points[0] ?? null
    const edge = points[1] ?? (drawing ? cursor : null)
    return { fill: EMPTY(), outline: EMPTY(), preview: EMPTY(), circle: circleCollection(center, edge) }
  }
  const polygon = shape === 'polygon' ? sketchPolygon(points) : null
  const closed = polygon && mode === 'complete'
  const last = points[points.length - 1]
  const previewCoordinates =
    drawing && last && cursor
      ? shape === 'polygon' && canFinishSketch(shape, points)
        ? [last, cursor, points[0]]
        : [last, cursor]
      : null
  return {
    fill: polygon ? collection(polygon) : EMPTY(),
    outline:
      points.length > 1
        ? collection({ type: 'LineString', coordinates: closed ? closeRing(points) : [...points] })
        : EMPTY(),
    preview: previewCoordinates ? collection({ type: 'LineString', coordinates: previewCoordinates }) : EMPTY(),
    circle: EMPTY(),
  }
}

/** Whether a click lands on the first vertex, in screen pixels. */
export function nearFirstVertex(first: { x: number; y: number }, click: { x: number; y: number }): boolean {
  return Math.hypot(first.x - click.x, first.y - click.y) <= CLOSE_SNAP_PX
}

export function formatSketchDistance(km: number): string {
  if (km >= 1) return `${formatNumber(km, { maximumFractionDigits: 2 })} km`
  return `${formatNumber(Math.round(km * 1000))} m`
}

export function formatSketchArea(squareMeters: number): string {
  if (squareMeters > 0 && squareMeters < 1000)
    return squareMeters < 1 ? '<1 m²' : formatNumber(Math.round(squareMeters)) + ' m²'
  const squareKm = squareMeters / 1_000_000
  if (squareKm >= 1) return formatSquareKm(squareKm, { digits: 2 })
  return `${formatNumber(squareMeters / 10_000, { maximumFractionDigits: 1 })} ha`
}

function collection<G extends GeoJSON.Geometry>(geometry: G): GeoJSON.FeatureCollection<G> {
  return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry }] }
}

function circleCollection(center: LngLat | null, edge: LngLat | null): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  if (!center || !edge) return EMPTY()
  const ring = circleCoordinates(center, distanceKm(center, edge))
  return ring.length ? collection({ type: 'Polygon', coordinates: [ring] }) : EMPTY()
}
