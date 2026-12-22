/**
 * The widths, dashes and sizes of the hill's lines and signs, shared by the website and Field so the two maps draw
 * one hill. DOM-free. Colours are in `skiHill.ts` and `winterStyle.ts`.
 */
import type { ExpressionSpecification } from 'maplibre-gl'
import { hillScale, signsAt, type SkiHill } from './skiHill'

export const width = (far: number, near: number): ExpressionSpecification => [
  'interpolate',
  ['linear'],
  ['zoom'],
  12,
  far,
  16,
  near,
]

export const OPEN_WIDTH: ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['zoom'],
  12,
  1.9,
  14,
  2.6,
  16,
  4.4,
  18,
  7,
]
/** A closed run's is nearly the same at every zoom: a dash is so many line widths long, so a line that grew would stretch it. */
export const CLOSED_WIDTH = width(1.9, 2.6)
export const CLOSED_DASHES = [4, 2]
export const CASE_WIDTH: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 12, 3.6, 16, 7, 18, 10]
export const SLOW_WIDTH: ExpressionSpecification = ['interpolate', ['exponential', 1.7], ['zoom'], 12, 7, 17, 60]
export const LIFT_WIDTH = width(2.2, 2.6)
export const LIFT_CASE_WIDTH = width(4, 5)
export const BOUNDARY_WIDTH = width(2.8, 3.6)
export const BOUNDARY_DASHES = [2.6, 1.5]

export const ARROW_SIZE: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 14.5, 0.45, 16, 0.7, 18, 1.1]
export const ARROW_OPACITY: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 14.3, 0, 14.8, 1]
export const LIFT_BAR_SIZE = width(0.55, 0.85)
export const STATION_SIZE = width(0.7, 1)
export const SIGN_SIZE = width(0.85, 1.1)
export const BADGE_SIZE = width(0.75, 1.1)
export const NAME_SIZE = width(10, 14)
export const AREA_NAME_SIZE = width(10, 13)

/**
 * Nothing below a zoom and this size from it, for Field: its layers cannot be switched by zoom as `showNames` does.
 * It grows over a hundredth of a zoom because MapLibre Native draws nothing at any zoom for a step from 0.
 */
export const sizeFrom = (zoom: number, size: number): ExpressionSpecification => [
  'interpolate',
  ['linear'],
  ['zoom'],
  zoom - 0.01,
  0,
  zoom,
  size,
]

/** A width in metres on the ground, read from each feature, as pixels at any zoom. */
export function groundWidth(latitude: number, more: number): ExpressionSpecification {
  const perMetre = 512 / (40_075_016.7 * Math.cos((latitude * Math.PI) / 180))
  const at = (zoom: number): ExpressionSpecification => ['+', more, ['*', ['get', 'width'], perMetre * 2 ** zoom]]
  return ['interpolate', ['exponential', 2], ['zoom'], 10, at(10), 20, at(20)]
}

/**
 * A sign waits for its zoom unseen rather than by a layer's `minzoom`, as the run names do. The first show `sooner`
 * zooms before the hill is 800 px across: a phone held upright shows the whole of it at half that or less.
 */
export function signOpacity(hill: SkiHill, sooner = 1): ExpressionSpecification {
  const { zoom: hillZoom } = hillScale(hill)
  const first = (count: number) => ['case', ['<', ['get', 'rank'], count], 1, 0]
  const at = [hillZoom - sooner, hillZoom + 1, hillZoom + 2]
  return [
    'step',
    ['zoom'],
    0,
    ...at.flatMap((zoom) => [zoom, first(signsAt(zoom, hillZoom))]),
  ] as ExpressionSpecification
}
