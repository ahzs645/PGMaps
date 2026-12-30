import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Feature, Geometry, Position } from 'geojson'
import type { Shape } from '../../src/lib/treeChange/mask'
import type { Projection } from '../sidewalks/ground'

export const cache = join(import.meta.dirname, '../../node_modules/.cache/tree-change')

/** One city's settings, in scripts/trees/cities. */
export type CityTrees = {
  id: string
  name: string
  release: string
  /** UTM zone the surveys are in. */
  zone: number
  surveys: [number, number]
  /** Together these are the city's limits. */
  communities: { path: string; name: string }
  minHeight: number
  /** Metres from a building, a street or a tree on the city's list within which each tree gets a number. */
  town: number
  streets: string
  /** The city's own list of trees, to see how many are found. */
  parkTrees: string
  /** Buildings, street lights, bridges and railways: nothing on or beside one is a tree. */
  notTrees: { service: string; buildings: string; layers: { path: string; metres: number }[] }
  /**
   * A crown where a smaller share of returns than this comes from a split pulse is a roof, a trailer or a rail car.
   * In Prince George 0.35 drops 1 in 140 of the city's listed trees, and 7 in 8 of the crowns found on railway tracks.
   */
  mostlyOneReturn: number
  /** A square metre where fewer returns than this are over 2 m has a wire over it and not leaves. */
  thin: number
  /** Square metres under which a crown is a pole or a twig. */
  smallest: number
}
export type SheetFrame = { sheet: string; west: number; north: number; width: number; height: number }

const NONE = -32768
const NO_SHARE = 255
/** What canopy.py writes for a cell: two heights in 16 bits and two shares in 8. */
const PARTS = {
  top: { from: 0, bytes: 2 },
  ground: { from: 2, bytes: 2 },
  several: { from: 4, bytes: 1 },
  high: { from: 5, bytes: 1 },
}
type Part = keyof typeof PARTS

const surveyFile = (city: string, sheet: string, year: number) => join(cache, city, `${sheet}-${year}.bin`)

/** Some rows of one of a sheet's grids, or null where it was not surveyed. */
function readRows(
  city: string,
  { sheet, width, height }: SheetFrame,
  year: number,
  part: Part,
  row = 0,
  rows = height,
) {
  const path = surveyFile(city, sheet, year)
  if (!existsSync(path)) return null
  const { from, bytes } = PARTS[part]
  const buffer = new ArrayBuffer(rows * width * bytes)
  const file = openSync(path, 'r')
  readSync(file, new Uint8Array(buffer), 0, buffer.byteLength, from * width * height + row * width * bytes)
  closeSync(file)
  return bytes === 2 ? new Int16Array(buffer) : new Uint8Array(buffer)
}

/** Millimetres each survey puts a sheet's bare ground over the ground both are measured from, and how far they disagree. */
export function levels(city: string, frames: SheetFrame[], years: [number, number]) {
  const middleOf = (tally: Uint32Array, share: number) => {
    const all = tally.reduce((sum, count) => sum + count, 0)
    let seen = 0
    return tally.findIndex((count) => (seen += count) > all * share)
  }
  const zero = 32768
  const gaps = new Uint32Array(65536)
  const bySheet = frames.map((frame) => {
    const grounds = years.map((year) => readRows(city, frame, year, 'ground'))
    const [first, second] = grounds
    if (first && second)
      first.forEach((then, i) => {
        if (then === NONE || second[i] === NONE) return
        gaps[Math.max(0, Math.min(65535, second[i] - then + zero))]++
      })
    return grounds.map((ground) => {
      if (!ground) return 0
      const tally = new Uint32Array(65536)
      for (const value of ground) if (value !== NONE) tally[value + zero]++
      const middle = middleOf(tally, 0.5)
      return middle < 0 ? 0 : middle - zero
    })
  })
  const middle = middleOf(gaps, 0.5)
  const off = new Uint32Array(65536)
  gaps.forEach((count, i) => (off[Math.abs(i - middle)] += count))
  return { bySheet, ground: { middle: (middle - zero) / 1000, most: middleOf(off, 0.9) / 1000 } }
}

export type Box = { west: number; north: number; width: number; height: number }

/** A survey's canopy heights in metres over a box, from every sheet under it, and how many pulses split. */
export function readBox(
  city: string,
  sheets: (SheetFrame & { levels: number[] })[],
  years: number[],
  which: number,
  { west, north, width, height }: Box,
) {
  const cells = new Float32Array(width * height).fill(NaN)
  const several = new Float32Array(width * height)
  const share = new Float32Array(width * height).fill(1)
  for (const sheet of sheets) {
    const [x0, x1] = [Math.max(west, sheet.west), Math.min(west + width, sheet.west + sheet.width)]
    const [y0, y1] = [Math.max(north - height, sheet.north - sheet.height), Math.min(north, sheet.north)]
    if (x0 >= x1 || y0 >= y1) continue
    const row = sheet.north - y1
    const [top, split, high] = (['top', 'several', 'high'] as const).map((part) =>
      readRows(city, sheet, years[which], part, row, y1 - y0),
    )
    if (!top || !split || !high) continue
    for (let y = 0; y < y1 - y0; y++)
      for (let x = x0; x < x1; x++) {
        const from = y * sheet.width + (x - sheet.west)
        if (top[from] === NONE || high[from] === NO_SHARE) continue
        const to = (north - y1 + y) * width + (x - west)
        const value = top[from] / 100 - sheet.levels[which] / 1000
        // Where two sheets meet, a cell can have a few returns in each.
        if (!(cells[to] >= value)) {
          cells[to] = value
          several[to] = split[from] / 200
          share[to] = high[from] / 200
        }
      }
  }
  return { cells, several, high: share }
}

/** Every feature in one of the city's map layers, kept between runs. */
export async function readLayer(city: string, service: string, path: string): Promise<Feature[]> {
  const file = join(cache, city, `${path.replace(/\W+/g, '-')}.json`)
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as Feature[]
  const all: Feature[] = []
  for (;;) {
    const query = new URLSearchParams({
      where: '1=1',
      outSR: '4326',
      outFields: 'OBJECTID',
      orderByFields: 'OBJECTID',
      resultOffset: String(all.length),
      resultRecordCount: '1000',
      f: 'geojson',
    })
    const reply = await fetch(`${service}/${path}/query?${query}`)
    if (!reply.ok) throw new Error(`${path} answered ${reply.status}`)
    const { features } = (await reply.json()) as { features?: Feature[] }
    if (!features) throw new Error(`${path} gave no features`)
    all.push(...features)
    if (features.length < 1000) break
  }
  mkdirSync(join(cache, city), { recursive: true })
  writeFileSync(file, JSON.stringify(all))
  return all
}

/** Shapes in UTM metres, each with the box it needs, `reach` metres round it. */
export type Placed = Shape & { reach: number; box: [west: number, south: number, east: number, north: number] }

export function placeShapes(
  features: { geometry: Geometry | null }[],
  projection: Projection,
  reach: number,
): Placed[] {
  const lines = (points: Position[]) =>
    points.map((point) => projection.forward(point.slice(0, 2) as [number, number]) as [number, number])
  const parts = (geometry: Geometry | null): Shape[] => {
    switch (geometry?.type) {
      case 'Point':
        return [{ lines: [lines([geometry.coordinates])], filled: false }]
      case 'LineString':
        return [{ lines: [lines(geometry.coordinates)], filled: false }]
      case 'MultiLineString':
        return geometry.coordinates.map((line) => ({ lines: [lines(line)], filled: false }))
      case 'Polygon':
        return [{ lines: geometry.coordinates.map(lines), filled: true }]
      case 'MultiPolygon':
        return geometry.coordinates.map((rings) => ({ lines: rings.map(lines), filled: true }))
      default:
        return []
    }
  }
  return features.flatMap(({ geometry }) =>
    parts(geometry).map((shape) => {
      const [xs, ys] = [0, 1].map((axis) => shape.lines[0].map((point) => point[axis]))
      const box = [Math.min(...xs) - reach, Math.min(...ys) - reach, Math.max(...xs) + reach, Math.max(...ys) + reach]
      return { ...shape, reach, box: box as Placed['box'] }
    }),
  )
}
