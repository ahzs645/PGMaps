import type { SceneCamera } from '@pgmaps/geo-toolkit/visualizations/react'
import type { Cloud } from '../cloud'
import type { Bounds } from '../sceneData'
import type { XYZ } from './model'

/**
 * Where a local file is drawn. These files name no machine-readable coordinate system, so their numbers are compared
 * with the plot's. A match means only that the numbers fall on the plot. It is never a check of the registration.
 */
export type Spot = 'map' | 'plot' | 'centre'
export type Datum = 'height' | 'elevation' | 'ground'
export interface PlacementChoice {
  spot?: Spot
  datum?: Datum
}
export interface Placement {
  spot: Spot
  datum: Datum
  /** Added to file coordinates in double precision before they become Float32. */
  shift: XYZ
  /** Spots and datums that would leave the file close enough to see. */
  spots: Spot[]
  datums: Datum[]
  /** False when nothing in the file ties it to the plot. */
  matched: boolean
  /** Horizontal gap to the plot in metres. Zero when they overlap. */
  away: number
  /** What was taken from elevations, in metres. */
  lowered: number
}

const NEAR = 1000
const NEAR_HEIGHT = 500

export function plotBox(cloud: Cloud): Bounds {
  const low = Math.min(0, cloud.heightRange[0]),
    high = cloud.heightRange[1]
  if (!cloud.detailTile) return [0, 0, low, cloud.size, cloud.size, high]
  const x = ((cloud.detailTile - 1) % 5) * 20,
    y = Math.floor((cloud.detailTile - 1) / 5) * 20
  return [x, y, low, x + 20, y + 20, high]
}

const gap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, a0 - b1, b0 - a1)
const absolute = (cloud: Cloud) => !!cloud.local && !cloud.local.normalized

/** The return nearest to a place in plan, and the height of the ground there as far as the returns tell. */
function groundAt(cloud: Cloud, x: number, y: number) {
  const { positions } = cloud
  let best = Infinity,
    near = 0,
    low = Infinity
  for (let i = 0; i < positions.length / 3; i++) {
    const d = Math.hypot(positions[3 * i] - x, positions[3 * i + 1] - y)
    if (d < best) {
      best = d
      near = i
    }
    if (d < 3) low = Math.min(low, positions[3 * i + 2])
  }
  return { near, height: !absolute(cloud) ? 0 : Number.isFinite(low) ? low : positions[3 * near + 2] }
}

export function placeFile(cloud: Cloud, file: Bounds, synthetic: boolean, choice: PlacementChoice = {}): Placement {
  const plot = plotBox(cloud)
  const middle = [(plot[0] + plot[3]) / 2, (plot[1] + plot[4]) / 2]
  const offsets: Record<Spot, [number, number]> = {
    map: [-cloud.origin[0], -cloud.origin[1]],
    plot: [0, 0],
    centre: [middle[0] - (file[0] + file[3]) / 2, middle[1] - (file[1] + file[4]) / 2],
  }
  const distance = ([x, y]: [number, number]) =>
    Math.hypot(gap(file[0] + x, file[3] + x, plot[0], plot[3]), gap(file[1] + y, file[4] + y, plot[1], plot[4]))
  const spots = (['map', 'plot', 'centre'] as const).filter((s) => distance(offsets[s]) <= NEAR)
  // A plot without a CRS has small numbers of its own, so only an overlap says anything there.
  const matched = !synthetic && distance(offsets.map) <= (cloud.crs ? NEAR : 0)
  const spot = choice.spot && spots.includes(choice.spot) ? choice.spot : matched ? 'map' : 'centre'
  const [dx, dy] = offsets[spot]
  const ground = groundAt(
    cloud,
    Math.min(plot[3], Math.max(plot[0], (file[0] + file[3]) / 2 + dx)),
    Math.min(plot[4], Math.max(plot[1], (file[1] + file[4]) / 2 + dy)),
  )
  const lowered = absolute(cloud)
    ? cloud.local!.originZ
    : cloud.elevation
      ? cloud.elevation[ground.near] - cloud.positions[3 * ground.near + 2]
      : null
  const heights: Partial<Record<Datum, number>> = {
    height: 0,
    ...(lowered !== null && { elevation: -lowered }),
    ground: ground.height - file[2],
  }
  const rise = (d: Datum) => gap(file[2] + heights[d]!, file[5] + heights[d]!, plot[2], plot[5])
  const order: Datum[] = absolute(cloud) ? ['elevation', 'height'] : ['height', 'elevation']
  const close = order.filter((d) => heights[d] !== undefined && rise(d) <= NEAR_HEIGHT)
  const datums: Datum[] = [...close, 'ground']
  const datum =
    choice.datum && datums.includes(choice.datum)
      ? choice.datum
      : synthetic || !close.length
        ? 'ground'
        : close.reduce((a, b) => (rise(b) < rise(a) ? b : a))
  return {
    spot,
    datum,
    shift: [dx, dy, heights[datum]!],
    spots,
    datums,
    matched,
    away: distance(offsets[spot]),
    lowered: lowered ?? 0,
  }
}

export const moved = (box: Bounds, [x, y, z]: XYZ): Bounds => [
  box[0] + x,
  box[1] + y,
  box[2] + z,
  box[3] + x,
  box[4] + y,
  box[5] + z,
]

/** The box when it reaches outside the plot, which the camera already fits. */
export function outside(cloud: Cloud, box: Bounds): Bounds | null {
  const plot = plotBox(cloud)
  return box.some((v, i) => (i < 3 ? v < plot[i] - 0.5 : v > plot[i] + 0.5)) ? box : null
}

/** An orthographic camera that keeps its direction and frames a box inside the scene's bounds. */
export function lookAt(camera: SceneCamera, bounds: Bounds, box: Bounds, width: number, height: number): SceneCamera {
  const a = (camera.azimuth * Math.PI) / 180,
    e = (camera.elevation * Math.PI) / 180
  const right = [Math.cos(a), -Math.sin(a), 0],
    up = [Math.sin(a) * Math.sin(e), Math.cos(a) * Math.sin(e), Math.cos(e)]
  const sum = (axis: number[], f: (i: number) => number) => axis.reduce((n, v, i) => n + v * f(i), 0)
  const shortest = Math.min(width, height)
  const margin = Math.min(0.2 * shortest, Math.max(8, 0.05 * shortest))
  const scale = (b: Bounds) => {
    const extent = (axis: number[]) =>
      Math.max(
        1e-5,
        sum(
          axis.map((v) => Math.abs(v)),
          (i) => b[i + 3] - b[i],
        ),
      )
    return Math.min((width - 2 * margin) / extent(right), (height - 2 * margin) / extent(up))
  }
  const fitted = scale(bounds)
  const zoom = Math.min(30, Math.max(0.5, (0.85 * scale(box)) / fitted))
  const from = (i: number) => (box[i] + box[i + 3] - bounds[i] - bounds[i + 3]) / 2
  return {
    ...camera,
    zoom,
    panX: -sum(right, from) * fitted * zoom,
    panY: sum(up, from) * fitted * zoom,
  }
}
