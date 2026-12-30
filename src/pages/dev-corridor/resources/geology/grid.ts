import { lngLatToMercator, mercatorToLngLat } from '@pgmaps/geo-toolkit/terrain'
import { unzlibSync } from 'fflate'
import { group, type Point } from '../model'

/** Match the three rock classes at producing mine points. The province has two more. */
export const rockTypes = {
  'sedimentary rocks': group('sedimentary rocks'),
  'intrusive rocks': group('intrusive rocks'),
  'volcanic rocks': group('volcanic rocks'),
  'metamorphic rocks': { group: 'Metamorphic', tint: '#c49ce8' },
  'ultramafic rocks': { group: 'Ultramafic', tint: '#abd972' },
}

type Unit = [keyof typeof rockTypes, string]
export type Overview = {
  asOf: string
  x: number
  y: number
  size: number
  width: number
  height: number
  units: (Unit | null)[]
  cells: string
}
export type Grid = Omit<Overview, 'cells'> & { cells: Uint16Array }
export type Reading = { at: Point; unit: Unit | null }

/** One 16-bit unit index per cell, little-endian, with zero reserved for missing classes. */
export function decodeOverview({ cells, ...meta }: Overview): Grid {
  const text = atob(cells)
  const compressed = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) compressed[i] = text.charCodeAt(i)
  const bytes = unzlibSync(compressed)
  const count = meta.width * meta.height
  if (bytes.length !== 2 * count) throw new Error('Incomplete bedrock overview')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const ids = new Uint16Array(count)
  for (let i = 0; i < count; i++) ids[i] = view.getUint16(i * 2, true)
  return { ...meta, cells: ids }
}

export function corners({ x, y, width, height, size }: Grid): [Point, Point, Point, Point] {
  const east = x + width * size
  const south = y + height * size
  return [mercatorToLngLat(x, y), mercatorToLngLat(east, y), mercatorToLngLat(east, south), mercatorToLngLat(x, south)]
}

export function sample(grid: Grid, at: Point): Unit | null {
  const [mx, my] = lngLatToMercator(...at)
  const col = Math.floor((mx - grid.x) / grid.size)
  const row = Math.floor((my - grid.y) / grid.size)
  if (col < 0 || col >= grid.width || row < 0 || row >= grid.height) return null
  return grid.units[grid.cells[row * grid.width + col]] ?? null
}

/** A point is stable across data refreshes, unlike the WFS object ID at its location. */
export function rockId([lon, lat]: Point) {
  return 'rock-' + lon.toFixed(6) + '_' + lat.toFixed(6)
}

export function rockPoint(id: string | null): Point | null {
  const match = id?.match(/^rock-(-?\d{1,3}\.\d{6})_(-?\d{1,2}\.\d{6})$/)
  if (!match || Math.abs(Number(match[1])) > 180 || Math.abs(Number(match[2])) > 86) return null
  return [Number(match[1]), Number(match[2])]
}

/** Copy native RGBA words. The same class filter drives the map and the visible mine points. */
export function colours(grid: Grid, omitted: string[]) {
  const swatches = new Map<string, number>()
  for (const { group, tint } of Object.values(rockTypes)) {
    if (omitted.includes(group)) continue
    const rgb = parseInt(tint.slice(1), 16)
    const rgba = new Uint8Array([rgb >>> 16, rgb >>> 8, rgb, 255])
    swatches.set(group, new Uint32Array(rgba.buffer)[0])
  }
  const palette = new Uint32Array(grid.units.length)
  grid.units.forEach((unit, id) => {
    if (unit) palette[id] = swatches.get(rockTypes[unit[0]].group) ?? 0
  })
  const pixels = new Uint32Array(grid.cells.length)
  for (let i = 0; i < pixels.length; i++) pixels[i] = palette[grid.cells[i]]
  return new Uint8ClampedArray(pixels.buffer)
}
