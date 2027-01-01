export type XYZ = [number, number, number]
export type TimedPosition = [number, number, number, number]
export type Quality = 'measured' | 'estimated'
export const STATES = ['hit', 'empty', 'occluded', 'unobserved'] as const
export type State = (typeof STATES)[number]

interface Registration {
  id: string
  quality: Quality
  note?: string
}
export interface Station extends Registration {
  xyz: XYZ
  time?: number
}
export interface Trajectory extends Registration {
  samples: TimedPosition[]
}
export interface VisibilityCell {
  index: XYZ
  state: State
  hits: number
  misses: number
  blocked: number
  fraction: number | null
}
export interface OcclusionGrid {
  origin: XYZ
  size: number
  cells: VisibilityCell[]
}

export const FORMAT = 'pgmaps-acquisition-v1'
export const MAX_FILE_BYTES = 32 * 1024 * 1024
export interface Acquisition {
  format: typeof FORMAT
  source: 'synthetic' | 'survey'
  title: string
  frame: string
  timeBase?: string
  stations: Station[]
  paths: Trajectory[]
  occlusion?: OcclusionGrid
}

export function cellCenter(grid: Pick<OcclusionGrid, 'origin' | 'size'>, index: XYZ): XYZ {
  return [
    grid.origin[0] + (index[0] + 0.5) * grid.size,
    grid.origin[1] + (index[1] + 0.5) * grid.size,
    grid.origin[2] + (index[2] + 0.5) * grid.size,
  ]
}

function record(value: unknown, name: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(name + ' must be a JSON object.')
  return value as Record<string, unknown>
}
function text(value: unknown, name: string) {
  if (typeof value !== 'string' || !value.trim() || value.length > 180) {
    throw Error(name + ' must be a non-blank string of at most 180 characters.')
  }
  return value.trim()
}
function series(value: unknown, name: string, max: number, min: number): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    throw Error(name + ' must be an array with ' + min + ' to ' + max + ' entries.')
  }
  return value
}
function finite(value: unknown, name: string) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw Error(name + ' must be a finite number.')
  return value
}
function seconds(value: unknown, name: string) {
  const n = finite(value, name)
  if (Math.abs(n) > Number.MAX_SAFE_INTEGER) throw Error(name + ' is outside the supported time range.')
  return n
}
function coordinates(value: unknown, name: string): XYZ {
  const a = series(value, name, 3, 3)
  const p: XYZ = [finite(a[0], name), finite(a[1], name), finite(a[2], name)]
  if (p.some((v) => Math.abs(v) > 100_000_000)) throw Error(name + ' is outside the supported coordinate range.')
  return p
}
function registration(row: Record<string, unknown>, name: string, ids: Set<string>): Registration {
  const id = text(row.id, name + '.id')
  if (ids.has(id)) throw Error(name + ' needs a unique ID.')
  ids.add(id)
  if (row.quality !== 'measured' && row.quality !== 'estimated') {
    throw Error(name + '.quality must be measured or estimated.')
  }
  return { id, quality: row.quality, note: row.note === undefined ? undefined : text(row.note, name + '.note') }
}
function count(value: unknown, name: string) {
  const n = finite(value, name)
  if (!Number.isSafeInteger(n) || n < 0 || n > 0xffffffff) throw Error(name + ' must be an unsigned 32-bit integer.')
  return n
}

function parseGrid(input: unknown): OcclusionGrid {
  const grid = record(input, 'occlusion')
  const origin = coordinates(grid.origin, 'occlusion.origin')
  const size = finite(grid.size, 'occlusion.size')
  if (size < 0.001 || size > 10000) throw Error('occlusion.size must be between 0.001 and 10,000 metres.')
  const seen = new Set<string>()
  const cells = series(grid.cells, 'occlusion.cells', 200_000, 1).map((item, i): VisibilityCell => {
    const name = 'occlusion.cells[' + i + ']'
    const row = record(item, name)
    const index = coordinates(row.index, name + '.index')
    if (!index.every(Number.isInteger)) throw Error(name + '.index needs three integer cell indices.')
    if (cellCenter({ origin, size }, index).some((v) => Math.abs(v) > 100_000_000)) {
      throw Error(name + ' is outside the supported coordinate range.')
    }
    const key = index.join(',')
    if (seen.has(key)) throw Error(name + ' repeats an existing cell.')
    seen.add(key)
    const hits = count(row.hits, name + '.hits')
    const misses = count(row.misses, name + '.misses')
    const blocked = count(row.blocked, name + '.blocked')
    const state = hits ? 'hit' : misses ? 'empty' : blocked ? 'occluded' : 'unobserved'
    if (row.state !== state) throw Error(name + '.state must match its pulse counts (' + state + ').')
    const fraction = row.fraction == null ? null : finite(row.fraction, name + '.fraction')
    if (fraction !== null && (state === 'unobserved' || fraction < 0 || fraction > 1)) {
      throw Error(name + '.fraction must be 0 to 1, or null for unknown and unobserved cells.')
    }
    return { index, state, hits, misses, blocked, fraction }
  })
  return { origin, size, cells }
}

/** A registration is supplied by the file. No scanner positions or visibility are estimated here. */
export function parseAcquisition(input: unknown): Acquisition {
  const root = record(input, 'File')
  if (root.format !== FORMAT) throw Error('Expected ' + FORMAT + '. Download the example for the file layout.')
  if (root.source !== 'survey' && root.source !== 'synthetic') throw Error('source must be survey or synthetic.')
  const title = text(root.title, 'title')
  const frame = text(root.frame, 'frame')
  const timeBase = root.timeBase === undefined ? undefined : text(root.timeBase, 'timeBase')
  const ids = new Set<string>()
  const stations = series(root.stations === undefined ? [] : root.stations, 'stations', 1000, 0).map((item, i) => {
    const name = 'stations[' + i + ']'
    const row = record(item, name)
    return {
      ...registration(row, name, ids),
      xyz: coordinates(row.xyz, name + '.xyz'),
      time: row.time === undefined ? undefined : seconds(row.time, name + '.time'),
    }
  })
  let remaining = 100_000
  const paths = series(root.paths === undefined ? [] : root.paths, 'paths', 100, 0).map((item, i) => {
    const name = 'paths[' + i + ']'
    const row = record(item, name)
    const registrationInfo = registration(row, name, ids)
    const entries = series(row.samples, name + '.samples', 100_000, 2)
    remaining -= entries.length
    if (remaining < 0) throw Error('Use at most 100,000 path samples across the file.')
    let previous = -Infinity
    const samples = entries.map((sample, j): TimedPosition => {
      const label = name + '.samples[' + j + ']'
      const values = series(sample, label, 4, 4)
      const xyz = coordinates(values.slice(0, 3), label)
      const time = seconds(values[3], label + ' time')
      if (time <= previous) throw Error(label + ' needs a strictly increasing time in seconds.')
      previous = time
      return [...xyz, time]
    })
    return { ...registrationInfo, samples }
  })
  const occlusion = root.occlusion === undefined ? undefined : parseGrid(root.occlusion)
  if (!stations.length && !paths.length && !occlusion) throw Error('Include stations, paths or an occlusion grid.')
  return { format: FORMAT, source: root.source, title, frame, timeBase, stations, paths, occlusion }
}
