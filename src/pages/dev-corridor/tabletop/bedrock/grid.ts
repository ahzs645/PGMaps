import { rockTypes } from '../../resources/geology/grid'
import type { Grid, NodeXY } from '../catalogue'

export const bedrockSource = {
  label: 'BC Geological Survey · Bedrock Geology',
  url: 'https://catalogue.data.gov.bc.ca/dataset/ef8476ed-b02d-4f5c-b778-0d44c9126144',
  licence: 'https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc',
  scale: 'Source maps range from 1:50,000 to 1:250,000.',
  caution:
    'Regional boundaries are approximate. Sampling the terrain grid adds no geological detail and cannot establish local exposure, depth or ore.',
} as const

type Frame = Pick<Grid, 'site' | 'epsg' | 'west' | 'north' | 'columns' | 'rows' | 'step'>
interface SourceUnit {
  /** Published BEDROCK_UNIT_ID, separate from both the row index and the WFS object ID. */
  id: number
  rockClass: keyof typeof rockTypes
  unit: string
  age: string | null
  lithology: string | null
  at: NodeXY
  count: number
}
export interface BedrockUnit extends SourceUnit {
  code: string
  group: string
  tint: string
}
export interface BedrockFile extends Frame {
  asOf: string
  mapped: number
  units: SourceUnit[]
  /** Pairs of exclusive column end and one-based local unit index for each row. */
  runs: number[][]
}
export interface Bedrock extends Omit<BedrockFile, 'units' | 'runs'> {
  units: BedrockUnit[]
  /** North-west first. Zero is unknown, n selects units[n - 1]. */
  cells: Uint16Array
}

const frameKeys = ['site', 'epsg', 'west', 'north', 'columns', 'rows', 'step'] as const
const optional = (s: string | null) => s === null || (typeof s === 'string' && !!s.trim())

/** Reject a stale or partial layer before attaching it to a different terrain surface. */
export function checkedBedrock(grid: Grid, file: BedrockFile): Bedrock {
  const { site, epsg, west, north, columns, rows, step } = grid
  const size = columns * rows
  if (
    !file ||
    frameKeys.some((k) => grid[k] !== file[k]) ||
    size !== grid.dm.length ||
    !Array.isArray(file.runs) ||
    file.runs.length !== rows ||
    !Array.isArray(file.units) ||
    !file.units.length ||
    file.units.length > 65535 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(file.asOf)
  )
    throw Error('The regional bedrock file does not match this terrain grid.')

  const cells = new Uint16Array(size)
  const counts = new Uint32Array(file.units.length + 1)
  for (let y = 0; y < rows; y++) {
    const runs = file.runs[y]
    if (!Array.isArray(runs) || runs.length % 2 || runs.length > columns * 2) throw Error('Invalid bedrock row.')
    let x = 0
    for (let j = 0; j < runs.length; j += 2) {
      const end = runs[j],
        id = runs[j + 1]
      if (
        !Number.isInteger(end) ||
        end <= x ||
        end > columns ||
        !Number.isInteger(id) ||
        id < 0 ||
        id > file.units.length
      )
        throw Error('Invalid bedrock coverage or unit index.')
      counts[id] += end - x
      for (; x < end; x++) {
        const i = y * columns + x
        if (id && grid.dm[i] === null) throw Error('Bedrock extends into unsupported terrain.')
        cells[i] = id
      }
    }
    if (x !== columns) throw Error('Incomplete bedrock row.')
  }
  if (size - counts[0] !== file.mapped) throw Error('Incomplete bedrock coverage.')

  const seen = new Set<number>()
  const units = file.units.map((u, i): BedrockUnit => {
    if (
      !u ||
      !Number.isSafeInteger(u.id) ||
      u.id <= 0 ||
      seen.has(u.id) ||
      typeof u.rockClass !== 'string' ||
      !Object.hasOwn(rockTypes, u.rockClass) ||
      typeof u.unit !== 'string' ||
      !u.unit.trim() ||
      !optional(u.age) ||
      !optional(u.lithology) ||
      !Array.isArray(u.at) ||
      u.at.length !== 2 ||
      !u.at.every(Number.isInteger) ||
      !u.count ||
      counts[i + 1] !== u.count
    )
      throw Error('Invalid regional bedrock unit.')
    const [x, y] = u.at
    if (x < 0 || y < 0 || x >= columns || y >= rows || cells[y * columns + x] !== i + 1)
      throw Error('The bedrock viewpoint lies outside its unit.')
    seen.add(u.id)
    return { ...u, code: u.unit.split(' - ', 1)[0], ...rockTypes[u.rockClass] }
  })
  return { site, epsg, west, north, columns, rows, step, asOf: file.asOf, mapped: file.mapped, units, cells }
}

/** Class labels use nearest nodes. Never interpolate, fill a gap or snap an outside pick to the edge. */
export function bedrockAt(data: Bedrock, [x, y]: NodeXY): BedrockUnit | null {
  const { columns, rows, cells, units } = data
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > columns - 1 || y > rows - 1) return null
  return units[cells[Math.round(y) * columns + Math.round(x)] - 1] ?? null
}

/** Top row first, sRGB bytes. Nearest sampling keeps the categories discrete.
 * Optional one-pixel contacts separate neighbouring units even within one class.
 * An unknown neighbour never defines a geological boundary. */
export function bedrockPixels({ columns, cells, units }: Bedrock, contacts = false) {
  const palette = [0, ...units.map(({ tint }) => parseInt(tint.slice(1), 16))]
  const rgba = new Uint8Array(4 * cells.length)
  for (let i = 0; i < cells.length; i++) {
    const id = cells[i]
    if (!id) continue
    const left = i % columns ? cells[i - 1] : 0
    const above = i >= columns ? cells[i - columns] : 0
    const edge = contacts && ((left && left !== id) || (above && above !== id))
    const rgb = palette[id]
    const shade = edge ? 0.45 : 1
    rgba[i * 4] = (rgb >>> 16) * shade
    rgba[i * 4 + 1] = ((rgb >>> 8) & 255) * shade
    rgba[i * 4 + 2] = (rgb & 255) * shade
    rgba[i * 4 + 3] = 255
  }
  return rgba
}
