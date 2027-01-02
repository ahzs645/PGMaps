import type { SceneGeometry } from '@pgmaps/geo-toolkit/visualizations/react'
import { resolveContinuousScale } from '@pgmaps/geo-toolkit/scales'
import { MISSING, resolveRamp, type Ramp, type Range } from '../attributes'
import type { ExtraGeometry } from '../extras/sceneExtra'
import { cubeTriangles, joinLines, pickOutline } from '../sceneAssembly'
import type { Bounds } from '../sceneData'
import {
  cellCenter,
  STATES,
  type Acquisition,
  type OcclusionGrid,
  type State,
  type Station,
  type Trajectory,
  type VisibilityCell,
  type XYZ,
} from './acquisition'

export const CLASS_LEGEND: Record<State, { label: string; colour: string; detail: string }> = {
  hit: { label: 'Hit', colour: '#45e3aa', detail: 'At least one return' },
  empty: { label: 'Empty', colour: '#62b8f8', detail: 'Seen through, no hit' },
  occluded: { label: 'Occluded', colour: '#c89af9', detail: 'Only behind returns' },
  unobserved: { label: 'Unobserved', colour: '#8799ae', detail: 'No pulse information' },
}
export const STATION_COLOUR = '#ffce62'
export const FRACTION_SCALE = resolveContinuousScale({
  domain: [0, 1],
  colors: ['#5766ce', '#a36de2', '#e46baa', '#fa8659', '#ffcf60', '#fff7ae'],
  missingColor: MISSING,
})

export interface ScannerOptions {
  showPath: boolean
  showStations: boolean
  /** Trajectories drawn while `showPath` is on, in file order. */
  paths: number[]
  /** The one that playback follows. */
  active: number
  palette: Ramp
}
export interface OcclusionOptions {
  colour: 'state' | 'fraction'
  hidden: State[]
  range: Range | null
}
export const SCANNER: ScannerOptions = { showPath: true, showStations: true, paths: [0], active: 0, palette: 'Forest' }

/** Hit and empty voxels fill the space the returns are in, so they start hidden when there is anything else to see. */
export function firstOcclusion(data: Acquisition): OcclusionOptions {
  const blind = data.occlusion?.cells.some((cell) => cell.state === 'occluded' || cell.state === 'unobserved')
  return { colour: 'state', hidden: blind ? ['hit', 'empty'] : [], range: null }
}

const rgb = (hex: string): XYZ => {
  const n = parseInt(hex.slice(1), 16)
  return [n >>> 16, (n >>> 8) & 255, n & 255]
}

export function pathLength(samples: number[][]) {
  let distance = 0
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]
    const b = samples[i]
    distance += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
  }
  return distance
}

/** Everything the file holds, in file coordinates. One shift places all of it, because its products share a frame. */
export function acquisitionBox(data: Acquisition): Bounds {
  const box: Bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  const include = (p: number[], r = 0) => {
    for (let k = 0; k < 3; k++) {
      box[k] = Math.min(box[k], p[k] - r)
      box[k + 3] = Math.max(box[k + 3], p[k] + r)
    }
  }
  for (const path of data.paths) for (const sample of path.samples) include(sample)
  for (const station of data.stations) include(station.xyz)
  const grid = data.occlusion
  if (grid) for (const cell of grid.cells) include(cellCenter(grid, cell.index), grid.size / 2)
  return box
}

/** Each visible path occupies a contiguous interval before the fixed stations. */
export interface Track {
  index: number
  path: Trajectory
  offset: number
  start: number
  end: number
}

/** What the scanner layer shows, in pick order: the samples of each path, then the stations. */
export function scannerItems(data: Acquisition, options: ScannerOptions) {
  const tracks: Track[] = []
  let first = Infinity
  let last = -Infinity
  let offset = 0
  data.paths.forEach((path, index) => {
    if (!options.paths.includes(index)) return
    const start = path.samples[0][3]
    const end = path.samples[path.samples.length - 1][3]
    tracks.push({ index, path, offset, start, end })
    offset += path.samples.length
    first = Math.min(first, start)
    last = Math.max(last, end)
  })
  // All paths use file seconds. Rebasing each at zero would fabricate a common start.
  const domain: Range | null = tracks.length ? [first, last] : null
  const samples = options.showPath ? tracks.flatMap((t) => t.path.samples) : []
  const stations = options.showStations ? data.stations : []
  const trackAt = (item: number) =>
    item < 0 || item >= samples.length ? undefined : tracks.find((t) => item < t.offset + t.path.samples.length)
  return {
    tracks,
    samples,
    stations,
    domain,
    timeline: domain && resolveRamp(domain, options.palette),
    trackAt,
    count: samples.length + stations.length,
  }
}
export type ScannerItems = ReturnType<typeof scannerItems>

const add = (p: number[], shift: XYZ): XYZ => [p[0] + shift[0], p[1] + shift[1], p[2] + shift[2]]

/** A symbolic tripod, `size` metres across. The top of its gold head is the supplied scanner position. */
function tripods(stations: Station[], firstPick: number, shift: XYZ, size: number): SceneGeometry {
  const positions: number[] = []
  const colors: number[] = []
  const pickIndices: number[] = []
  const gold = rgb(STATION_COLOUR)
  stations.forEach((station, i) => {
    const [x, y, z] = add(station.xyz, shift)
    const face = (corners: number[], shade: number) => {
      positions.push(...corners)
      for (let v = 0; v < 3; v++) colors.push(...gold.map((c) => Math.round(c * shade)))
      pickIndices.push(firstPick + i)
    }
    const r = size / 2
    const ring = Array.from({ length: 4 }, (_, k) => {
      const a = (k * Math.PI) / 2
      return [x + r * 0.55 * Math.cos(a), y + r * 0.55 * Math.sin(a), z - r * 0.7]
    })
    ring.forEach((p, k) => {
      const q = ring[(k + 1) % 4]
      face([x, y, z, ...p, ...q], 0.82 + 0.06 * k)
      face([x, y, z - r * 1.4, ...p, ...q], 0.6)
    })
    for (let k = 0; k < 3; k++) {
      const a = (k * 2 * Math.PI) / 3
      const w = r * 0.12
      const foot = [x + r * 1.2 * Math.cos(a), y + r * 1.2 * Math.sin(a), z - r * 3.6]
      face(
        [x - w * Math.sin(a), y + w * Math.cos(a), z - r, x + w * Math.sin(a), y - w * Math.cos(a), z - r, ...foot],
        0.7,
      )
    }
  })
  return {
    positions: new Float32Array(positions),
    colors: new Uint8Array(colors),
    pickIndices: new Int32Array(pickIndices),
  }
}

/** Paths as lines with a dot at each sample, and the stations. A line picks the sample it starts from. */
export function scannerGeometry(items: ScannerItems, shift: XYZ, plotSize: number): ExtraGeometry {
  const { tracks, samples, stations, timeline } = items
  const n = samples.length
  const positions = new Float32Array(n * 3)
  const colors = new Uint8Array(n * 3)
  const segments = timeline && n ? n - tracks.length : 0
  const lines = {
    positions: new Float32Array(segments * 6),
    colors: new Uint8Array(segments * 6),
    pickIndices: new Int32Array(segments),
  }
  let at = 0
  if (timeline && n)
    for (const { path, offset } of tracks)
      path.samples.forEach((sample, i) => {
        const v = 3 * (offset + i)
        positions.set(add(sample, shift), v)
        timeline.writeRgb(colors, v, sample[3])
        // Each path starts a line of its own, so gaps between paths are never joined.
        if (!i) return
        lines.positions.set(positions.subarray(v - 3, v + 3), at * 6)
        lines.colors.set(colors.subarray(v - 3, v + 3), at * 6)
        lines.pickIndices[at++] = offset + i - 1
      })
  return {
    ...(n && { points: { positions, colors, pickIndices: Int32Array.from({ length: n }, (_, i) => i) }, lines }),
    ...(stations.length && { triangles: tripods(stations, n, shift, Math.max(0.8, plotSize * 0.016)) }),
  }
}

export function scannerPosition({ samples, stations }: ScannerItems, item: number) {
  return samples[item] ?? stations[item - samples.length].xyz
}

/** Add a white box round the picked sample or station, without building the rest again. */
export function withMark(geometry: ExtraGeometry, position: number[], shift: XYZ, half: number): ExtraGeometry {
  return { ...geometry, lines: joinLines(geometry.lines, pickOutline(add(position, shift), [half, half, half])) }
}

/** Class totals describe the whole file. `cells` are the records that pass the filters, in pick order. */
export function occlusionItems(grid: OcclusionGrid, { hidden, range }: OcclusionOptions) {
  const totals: Record<State, number> = { hit: 0, empty: 0, occluded: 0, unobserved: 0 }
  const cells = grid.cells.filter((cell) => {
    totals[cell.state]++
    return (
      !hidden.includes(cell.state) &&
      (!range || (cell.fraction !== null && cell.fraction >= range[0] && cell.fraction <= range[1]))
    )
  })
  return { totals, cells }
}

/** Two triangles a face, or 34 MB of vertices at this limit. The scene also copies them when it joins its layers. */
export const MAX_FACES = 300_000

/** Faces left after those between two shown cubes are dropped. Null when the indices are too far apart to number. */
export function openFaces(cells: readonly VisibilityCell[]) {
  const low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity]
  for (const { index } of cells)
    for (let k = 0; k < 3; k++) {
      low[k] = Math.min(low[k], index[k])
      high[k] = Math.max(high[k], index[k])
    }
  const wide = high[0] - low[0] + 3,
    deep = high[1] - low[1] + 3
  if (wide * deep * (high[2] - low[2] + 3) > Number.MAX_SAFE_INTEGER || Math.max(wide, deep) > 2 ** 30) return null
  const steps = [1, -1, wide, -wide, wide * deep, -wide * deep]
  const key = ([x, y, z]: XYZ) => x - low[0] + 1 + wide * (y - low[1] + 1 + deep * (z - low[2] + 1))
  const filled = new Set(cells.map((cell) => key(cell.index)))
  let faces = 0
  for (const at of filled) for (const step of steps) if (!filled.has(at + step)) faces++
  return faces
}

/** Cubes while they stay light enough to orbit, otherwise a dot at each centre. */
export function occlusionGeometry(
  grid: OcclusionGrid,
  cells: readonly VisibilityCell[],
  colour: OcclusionOptions['colour'],
  shift: XYZ,
) {
  const centres = new Float32Array(cells.length * 3)
  const colors = new Uint8Array(cells.length * 3)
  const swatches = Object.fromEntries(STATES.map((s) => [s, rgb(CLASS_LEGEND[s].colour)])) as Record<State, XYZ>
  cells.forEach((cell, i) => {
    centres.set(add(cellCenter(grid, cell.index), shift), 3 * i)
    if (colour === 'state') colors.set(swatches[cell.state], 3 * i)
    else FRACTION_SCALE.writeRgb(colors, 3 * i, cell.fraction)
  })
  const faces = openFaces(cells)
  const solid = faces !== null && faces <= MAX_FACES
  const geometry: ExtraGeometry = solid
    ? { triangles: cubeTriangles(centres, colors, grid.size) }
    : { points: { positions: centres, colors, pickIndices: Int32Array.from(cells, (_, i) => i) } }
  return { geometry, solid, faces }
}
