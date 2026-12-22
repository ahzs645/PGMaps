/** Pipelines as deck.gl layers: a tube on stands over the mapped route, lower at rivers and stepped over other pipes. */
import { LineLayer } from '@deck.gl/layers'
import { SimpleMeshLayer } from '@deck.gl/mesh-layers'
import type { Layer } from '@deck.gl/core'
import { metresPerPixel, solidModel, tubeSolid, type SolidMesh } from '@pgmaps/geo-toolkit/calculations/solid-models'
import { bearingTo, metresBetween, nearestOnLine } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { crossingsOf } from './exposure'
import type { Point, TwinLine } from './model'
import {
  chosen,
  exposedColor,
  faded,
  heldOn,
  material,
  meshFor,
  mix,
  nested,
  pink,
  rgb,
  rise,
  shifted,
  type Ground,
  type ModelScene,
  type Vertex,
} from './drawing'

const measured = new WeakMap<TwinLine, number[]>()
/** Reads places along a line quickly: the distance to each of its points is added up once. */
export function ruler(line: TwinLine) {
  const { path } = line
  let sums = measured.get(line)
  if (!sums) {
    sums = [0]
    for (let i = 1; i < path.length; i++) sums.push(sums[i - 1] + metresBetween(path[i - 1], path[i]))
    measured.set(line, sums)
  }
  const all = sums
  return {
    sums: all,
    length: all[all.length - 1],
    at(along: number): Point {
      let [low, high] = [0, all.length - 1]
      while (high - low > 1) {
        const middle = (low + high) >> 1
        if (all[middle] <= along) low = middle
        else high = middle
      }
      const share = Math.min(1, Math.max(0, (along - all[low]) / (all[high] - all[low] || 1)))
      return [mix(path[low][0], path[high][0], share), mix(path[low][1], path[high][1], share)]
    },
  }
}

export interface Piece {
  position: Vertex
  end: Vertex
  length: number
  orientation: [number, number, number]
  along: number
  /** It passes under a river here. */
  under: boolean
}
interface Stand {
  position: Vertex
  tall: number
  yaw: number
  along: number
  shown: number
}

/** A stand one metre high for a pipe of one metre radius: two posts, a beam under the pipe and feet. */
function standSolid(): SolidMesh {
  const model = solidModel()
  const steel: Vertex = [0.72, 0.75, 0.79]
  for (const side of [-1, 1]) {
    model.box([0, side * 1.7, 0], [0.42, 0.42, 1], steel)
    model.box([0, side * 1.7, 0], [1.1, 1.1, 0.06], [0.5, 0.52, 0.55])
    model.tube([0, side * 1.7, 0.18], [0, -side * 1.7, 0.82], 0.12, 0.12, steel, 4, false)
  }
  model.box([0, 0, 0.86], [0.7, 4.2, 0.14], steel)
  return model.mesh()
}

/** Metres round a crossing over which the pipe changes height, and how it goes there. */
export function pipeShape(scene: Pick<ModelScene, 'site' | 'tops'>, line: TwinLine, radius: number) {
  const lift = radius * 3.6
  const all = crossingsOf(scene.site)
  const near = all.filter((item) => item.line === line.id && item.kind !== 'power')
  // Which of two pipes is on top is not on record. The one named first is drawn over the other until a crew has looked.
  const steps = all
    .filter((item) => item.kind === 'pipe' && (scene.tops?.[item.id] ?? item.line) === line.id)
    .flatMap((item) =>
      item.line === line.id
        ? [item.along]
        : item.otherLine === line.id
          ? [nearestOnLine(item.point, line.path).along]
          : [],
    )
  const dips = near.filter((item) => item.kind === 'river').map((item) => item.along)
  const wide = Math.max(45, radius * 7)
  return {
    lift,
    stations: [...steps, ...dips].flatMap((along) =>
      [-1.6, -1.25, -0.9, -0.5, 0, 0.5, 0.9, 1.25, 1.6].map((share) => along + share * wide),
    ),
    under: (along: number) => dips.some((at) => Math.abs(at - along) < wide * 0.9),
    height(along: number) {
      const over = Math.max(0, ...steps.map((at) => 1 - rise(Math.abs(at - along) / wide, 0.5, 1.6)))
      const down = Math.max(0, ...dips.map((at) => 1 - rise(Math.abs(at - along) / wide, 0.9, 1.6)))
      return mix(lift + over * radius * 3.4, radius * 0.5, down)
    },
  }
}

export function pipeLayers(scene: ModelScene, line: TwinLine, zoom: number, ground: Ground): Layer[] {
  const pixel = metresPerPixel(line.path[0][1], zoom)
  const radius = Math.max(0.45, pixel * 1.9)
  const { length, sums, at } = ruler(line)
  const shape = pipeShape(scene, line, radius)
  const colorOf = exposedColor(scene, line.id)
  const held = heldOn(scene, line.id)
  const looked = scene.pipe?.line === line ? scene.pipe.along : null
  const hold = Math.max(40, pixel * 16)

  // Pieces start on a fixed grid, at bends, at crossings and where a colour changes, so a colour ends where it should.
  const step = Math.min(240, 30 * nested(30 / pixel, 20).stride)
  const marks = new Set<number>([0, length, ...sums])
  for (let along = step; along < length; along += step) marks.add(along)
  const extra = [
    ...shape.stations,
    ...scene.exposures.filter((item) => item.line === line.id).flatMap(({ from, to }) => [from, to]),
    ...scene.held.filter((item) => item.line === line.id).flatMap(({ from, to }) => [from, to]),
    ...(looked === null ? [] : [looked - hold, looked + hold]),
  ]
  for (const along of extra) if (along > 0 && along < length) marks.add(along)
  const tops = [...marks]
    .sort((a, b) => a - b)
    .map((along) => {
      const point = at(along)
      const z = ground(point, `${line.id}:${along.toFixed(0)}`)
      return { along, point, z: z === null ? null : z + shape.height(along) }
    })
  const pieces: Piece[] = []
  for (let i = 1; i < tops.length; i++) {
    const [a, b] = [tops[i - 1], tops[i]]
    if (a.z === null || b.z === null || b.along - a.along < 0.01) continue
    const flat = metresBetween(a.point, b.point)
    pieces.push({
      position: [...a.point, a.z],
      end: [...b.point, b.z],
      length: Math.hypot(flat, b.z - a.z) + radius * 0.5,
      orientation: [(-Math.atan2(b.z - a.z, flat) * 180) / Math.PI, 90 - bearingTo(a.point, b.point), 0],
      along: (a.along + b.along) / 2,
      under: shape.under((a.along + b.along) / 2),
    })
  }

  const { stride, between } = nested(24 / pixel, 54)
  const stands: Stand[] = []
  const half = (24 * stride) / (between > 0 && stride > 1 ? 2 : 1)
  for (let i = 1; i * half < length; i++) {
    const along = i * half
    if (shape.under(along)) continue
    const point = at(along)
    const z = ground(point, `${line.id}:stand${along}`)
    if (z === null) continue
    stands.push({
      position: [...point, z],
      tall: shape.height(along) - radius * 0.9,
      yaw: 90 - bearingTo(at(Math.max(0, along - 4)), at(Math.min(length, along + 4))),
      along,
      shown: half === 24 * stride || i % 2 === 0 ? 1 : between,
    })
  }
  const shade = (piece: Piece) => {
    const color = colorOf(piece.along)
    const base =
      looked !== null && Math.abs(piece.along - looked) <= hold
        ? chosen
        : color
          ? rgb(color)
          : held(piece.along)
            ? chosen
            : pink
    return piece.under ? faded(base, 0.45) : base
  }
  const tube = {
    mesh: meshFor('tube', () => tubeSolid(12)),
    getPosition: ({ position }: Piece) => position,
    getOrientation: ({ orientation }: Piece) => orientation,
  }
  const triggers = [scene.exposures, scene.held, looked, hold]
  return [
    new SimpleMeshLayer<Stand>({
      id: `pipe-stands-${line.id}`,
      data: stands,
      mesh: meshFor('stand', standSolid),
      getPosition: ({ position }) => position,
      getOrientation: ({ yaw }) => [0, yaw, 0],
      getScale: ({ tall }) => [radius, radius, tall],
      getColor: ({ along, shown }) => {
        const color = colorOf(along)
        return faded(color ? rgb(color) : [226, 228, 232, 255], shown)
      },
      updateTriggers: { getScale: radius, getColor: triggers },
      material,
    }),
    new SimpleMeshLayer<Piece>({
      id: `pipe-${line.id}`,
      data: pieces,
      ...tube,
      getScale: ({ length }) => [length, radius, radius],
      getColor: shade,
      updateTriggers: { getColor: triggers, getScale: radius },
      material,
      pickable: true,
      onClick: ({ object }, event) => {
        if (object) scene.onPipe(line.id, object.along, shifted(event))
      },
    }),
    // A line over the tube takes the pointer a little either side of it: a pipe four pixels wide is hard to hit.
    new LineLayer<Piece>({
      id: `pipe-hold-${line.id}`,
      data: pieces,
      getSourcePosition: ({ position }) => position,
      getTargetPosition: ({ end }) => end,
      getColor: (piece) => {
        const color = colorOf(piece.along)
        return color ? rgb(color, 60) : held(piece.along) ? faded(chosen, 0.2) : [255, 255, 255, 1]
      },
      getWidth: 15,
      updateTriggers: { getColor: triggers },
      pickable: true,
      onClick: ({ object }, event) => {
        if (object) scene.onPipe(line.id, object.along, shifted(event))
      },
    }),
  ]
}
