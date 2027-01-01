import type { PointSceneProps, SceneGeometry } from '@pgmaps/geo-toolkit/visualizations/react'
import { resolveContinuousScale } from '@pgmaps/geo-toolkit/scales'
import { MISSING, resolveRamp, type Ramp, type Range } from '../attributes'
import { cellCenter, type Acquisition, type State, type Trajectory, type XYZ } from './acquisition'

export const CLASS_LEGEND = {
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
export interface SceneOptions {
  mode: 'scans' | 'occlusion'
  showPath: boolean
  showStations: boolean
  grid: boolean
  pathIndex: number
  extraPaths: number[]
  palette: Ramp
  colour: 'state' | 'fraction'
  hidden: State[]
  range: Range | null
}
export function initialOptions(data: Acquisition): SceneOptions {
  return {
    mode: data.occlusion ? 'occlusion' : 'scans',
    showPath: true,
    showStations: true,
    grid: true,
    pathIndex: 0,
    extraPaths: [],
    palette: 'Forest',
    colour: 'state',
    hidden: [],
    range: null,
  }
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

/** Each visible path occupies a contiguous interval before the fixed stations. */
export interface Track {
  index: number
  path: Trajectory
  offset: number
  start: number
  end: number
}

function trajectories(data: Acquisition, options: SceneOptions) {
  const tracks: Track[] = []
  let first = Infinity
  let last = -Infinity
  let offset = 0
  data.paths.forEach((path, index) => {
    if (index !== options.pathIndex && !options.extraPaths.includes(index)) return
    const start = path.samples[0][3]
    const end = path.samples[path.samples.length - 1][3]
    tracks.push({ index, path, offset, start, end })
    offset += path.samples.length
    first = Math.min(first, start)
    last = Math.max(last, end)
  })
  // All paths use file seconds. Rebasing each at zero would fabricate a common start.
  const domain: Range | null = tracks.length ? [first, last] : null
  const timeline = domain && resolveRamp(domain, options.palette)
  const samples = !options.showPath
    ? []
    : tracks.length === 1
      ? tracks[0].path.samples
      : tracks.flatMap((t) => t.path.samples)
  function trackAt(item: number) {
    if (options.mode !== 'scans' || item < 0 || item >= samples.length) return
    return tracks.find((t) => item < t.offset + t.path.samples.length)
  }
  return { tracks, samples, domain, timeline, trackAt }
}

/** Stable bounds across class filters. Strip the shared offset before casting projected metres to Float32. */
export function acquisitionScene(data: Acquisition, options: SceneOptions) {
  const grid = options.mode === 'occlusion' ? data.occlusion : undefined
  const routes = trajectories(data, options)
  const { tracks, samples, timeline } = routes
  const stations = options.showStations ? data.stations : []
  const totals = { hit: 0, empty: 0, occluded: 0, unobserved: 0 }
  const lower: XYZ = [Infinity, Infinity, Infinity]
  const upper: XYZ = [-Infinity, -Infinity, -Infinity]
  const include = (p: number[]) => {
    for (let d = 0; d < 3; d++) {
      lower[d] = Math.min(lower[d], p[d])
      upper[d] = Math.max(upper[d], p[d])
    }
  }
  // Include all scan positions even when hidden so toggling context does not shift the frame.
  for (const { path } of tracks) for (const p of path.samples) include(p)
  for (const station of data.stations) include(station.xyz)
  const cells =
    grid?.cells.filter((cell) => {
      include(cellCenter(grid, cell.index))
      totals[cell.state]++
      return (
        !options.hidden.includes(cell.state) &&
        (!options.range ||
          (cell.fraction !== null && cell.fraction >= options.range[0] && cell.fraction <= options.range[1]))
      )
    }) ?? []
  const center: XYZ = [(lower[0] + upper[0]) / 2, (lower[1] + upper[1]) / 2, (lower[2] + upper[2]) / 2]
  const relative = (p: number[]): XYZ => [p[0] - center[0], p[1] - center[1], p[2] - center[2]]
  const span = upper.map((v, i) => v - lower[i])
  const extent = Math.max(...span, grid?.size ?? 1)
  const pad = extent * 0.055
  const half = span.map((s) => s / 2 + pad)
  const bounds: PointSceneProps['bounds'] = [-half[0], -half[1], -half[2], half[0], half[1], half[2]]
  const count = grid ? cells.length : samples.length + stations.length
  const positions = new Float32Array(count * 3)
  const colors = new Uint8Array(count * 3)
  const linePositions: number[] = []
  const lineColors: number[] = []
  const segment = (a: XYZ, b: XYZ, c: XYZ, d: XYZ = c) => {
    linePositions.push(...a, ...b)
    lineColors.push(...c, ...d)
  }
  if (options.grid) {
    const plane = -span[2] / 2 - (grid?.size ? grid.size * 0.5 : pad * 0.9)
    const base: XYZ = [38, 65, 81]
    for (let i = -10; i <= 10; i++) {
      const x = (half[0] * i) / 10,
        y = (half[1] * i) / 10
      segment([-half[0], y, plane], [half[0], y, plane], base)
      segment([x, -half[1], plane], [x, half[1], plane], base)
    }
  }
  if (grid) {
    const swatches = {
      hit: rgb(CLASS_LEGEND.hit.colour),
      empty: rgb(CLASS_LEGEND.empty.colour),
      occluded: rgb(CLASS_LEGEND.occluded.colour),
      unobserved: rgb(CLASS_LEGEND.unobserved.colour),
    }
    cells.forEach((cell, i) => {
      positions.set(relative(cellCenter(grid, cell.index)), 3 * i)
      if (options.colour === 'state') colors.set(swatches[cell.state], 3 * i)
      else FRACTION_SCALE.writeRgb(colors, 3 * i, cell.fraction)
    })
  }
  // Trajectory vertices are directly pickable in the scans view. The line is also a registered overlay on cubes.
  if (timeline && options.showPath) {
    const route = grid ? new Uint8Array(samples.length * 3) : colors
    for (const { path, offset } of tracks) {
      // Reset each line at the path boundary, even for coincident timestamps.
      let previous: XYZ | null = null
      let previousColor: XYZ = [0, 0, 0]
      path.samples.forEach((sample, i) => {
        const vertex = 3 * (offset + i)
        const point = relative(sample)
        timeline.writeRgb(route, vertex, sample[3])
        const colour: XYZ = [route[vertex], route[vertex + 1], route[vertex + 2]]
        if (previous) segment(previous, point, previousColor, colour)
        previous = point
        previousColor = colour
        if (!grid) positions.set(point, vertex)
      })
    }
  }
  const gold = rgb(STATION_COLOUR)
  stations.forEach(({ xyz }, i) => {
    const p = relative(xyz)
    const [x, y, z] = p
    const r = pad * 0.48
    // A symbolic three-legged marker. The tip is the supplied scanner position.
    for (let j = 0; j < 3; j++) {
      const theta = (j * 2 * Math.PI) / 3
      segment(p, [x + r * Math.cos(theta), y + r * Math.sin(theta), z - r * 1.8], gold)
    }
    segment([x - r / 2, y, z], [x + r / 2, y, z], gold)
    segment([x, y - r / 2, z], [x, y + r / 2, z], gold)
    if (!grid) {
      positions.set(p, 3 * (samples.length + i))
      colors.set(gold, 3 * (samples.length + i))
    }
  })
  const lines: SceneGeometry = { positions: new Float32Array(linePositions), colors: new Uint8Array(lineColors) }
  return {
    geometry: { positions, colors, lines, bounds, voxelSize: grid?.size, pointSize: samples.length > 2000 ? 4 : 8 },
    ...routes,
    stations,
    cells,
    totals,
    count,
  }
}
export type AcquisitionScene = ReturnType<typeof acquisitionScene>
