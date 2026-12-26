/** Types of `grids.js`, for the saver and the tests. */
import type { RasterStyle } from '@/lib/rasterSources/types'
import type { Corners } from '../carried'

export interface Frame {
  /** Longitude and latitude of a place across and down the picture, 0 to 1. */
  place(u: number, v: number): [number, number]
  at(lng: number, lat: number): [number, number]
}
export interface LegendRow {
  min?: number
  max?: number
  value?: number
  color: string | null
  label: string
}
export interface GridCells {
  values: ArrayLike<number>
  width: number
  height: number
  cell: readonly [number, number]
  frame: Frame
}
export function frameOf(corners: Corners): Frame
export function stepFor(range: number, whole: boolean): number
export function packCells(
  values: ArrayLike<number>,
  width: number,
  height: number,
  noData?: number | null,
): { bytes: Uint8Array; base: number; step: number; minimum: number; maximum: number } | null
export function unpackCells(bytes: Uint8Array, width: number, height: number, base: number, step: number): Float32Array
export function rampAt(ramp: { colors: readonly string[]; at?: readonly number[] }, share: number): number[]
export function colourGrid(values: ArrayLike<number>, style: RasterStyle): Uint8ClampedArray
export function roundStep(range: number, parts: number): number
export function legendRows(style: RasterStyle, minimum: number, maximum: number): LegendRow[]
export function cellsInRing(ring: readonly (readonly [number, number])[], width: number, height: number): number[]
export interface GridSummary {
  count: number
  cells: number
  counts: number[]
  other: number
  mean?: number
  median?: number
  p95?: number
  minimum?: number
  maximum?: number
}
export function summarize(values: ArrayLike<number>, rows: readonly LegendRow[], cells?: readonly number[]): GridSummary
export function shareOver(values: ArrayLike<number>, height: number, cells?: readonly number[]): number
export function valueAt(grid: GridCells, lng: number, lat: number): number
export function subtract(
  first: GridCells,
  second: GridCells,
): {
  values: Float32Array
  on: GridCells
  averaged: boolean
  both: number
  onlyFirst: number
  onlySecond: number
}
export function closeness(
  values: ArrayLike<number>,
  near: number,
  cells?: readonly number[],
): { count: number; distance: number; spread: number; near: number }
export function differenceClasses(unit: string, range: number, apart?: number): LegendRow[]
export function placesAlong(
  line: readonly (readonly [number, number])[],
  lengths: readonly number[],
  count: number,
): [metres: number, lng: number, lat: number][]
export function geoTiff(grid: {
  values: ArrayLike<number>
  width: number
  height: number
  native: { epsg: number; bounds: readonly number[] }
}): ArrayBuffer
export function gridDigits(step: number): number
