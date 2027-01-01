/**
 * The campus's lines for laying over a photo: the edges of buildings, roads, walks, curbs and stairs, in the metres and
 * the heights that the first-person view draws them at. Made with the model, by its workers. No DOM and no map.
 */
import { lineList, type LineList } from '@/lib/photoMatching/surfaceLines'
import grid from '../campus-ground.json'
import { campusPhotoEdges, type CampusPhotoEdge } from '../campusPhotoEdges'
import { campusShells } from '../closedBuildings'
import { curbPoints, type CampusCurbs } from '../curbPieces'
import { storeyElevation, type Venue } from '../mapFloors'
import { flightLines } from '../outdoorPieces'
import { lineCutter, withOutside } from '../outside'
import { outsideOf } from '../outsideGroups'
import type { SurfaceKind } from '../shellSurfaces'
import type { XY } from '../solids'
import standingGrounds from '../standing-grounds.json'
import { creases, longCreases } from './creases'
import { groundOrder } from './cutGround'
import { metres, placeOf, type Shapes, type WalkGround } from './outdoors'
import { outsideLines } from './outsideLines'
import type { Part } from './part'
import { campusSpot } from './venueFrames'

export const lineLayers = [
  'paths',
  'roads',
  'crosswalks',
  'curbs',
  'stairs',
  'buildings',
  'openings',
  'railings',
  'walls',
] as const
export type LineLayer = (typeof lineLayers)[number]
export type CampusLines = Partial<Record<LineLayer, LineList>>

type Place = [x: number, y: number, z: number]

/** Metres over the ground that a line lies, so that the ground does not take it. */
const OVER = 0.03
/** Metres between two points of a line on the ground, which it has to follow. */
const PACE = 1
/** Metres to each side of an edge where it is asked what lies there. */
const BESIDE = 0.2

/** What a line of the ground is the edge of. */
const families = {
  roads: new Set(['road', 'parking']),
  paths: new Set(['walk', 'plaza', 'gravel', 'track']),
}
type Family = keyof typeof families
const familyOf = (kind?: string) => (Object.keys(families) as Family[]).find((name) => kind && families[name].has(kind))

function inside(rings: readonly XY[][], x: number, z: number) {
  let odd = false
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [[ax, az], [bx, bz]] = [ring[i], ring[j]]
      if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) odd = !odd
    }
  return odd
}

/**
 * The edges of the roads and walks as one sees them: where one kind of ground ends. The drawings lie over each other
 * and side by side, and what one of them has under another, or in the middle of a road, is no edge.
 */
export function groundEdges(shapes: Shapes, at: (place: readonly number[]) => XY = metres.at) {
  const drawn = shapes.features
    .flatMap(({ geometry, properties: { kind } }) =>
      (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).map((rings) => {
        const own = rings.map((ring) => ring.map((place) => at(place)))
        const xs = own[0].map(([x]) => x)
        const zs = own[0].map(([, z]) => z)
        return { kind, rings: own, box: [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)] }
      }),
    )
    .sort((a, b) => groundOrder.indexOf(a.kind) - groundOrder.indexOf(b.kind))
  const solid = drawn.filter(({ kind }) => kind !== 'crossing')
  const kindAt = (x: number, z: number) =>
    solid.find(({ rings, box }) => x >= box[0] && x <= box[1] && z >= box[2] && z <= box[3] && inside(rings, x, z))
      ?.kind
  const lines: Record<Family | 'crosswalks', XY[][]> = { roads: [], paths: [], crosswalks: [] }
  for (const { kind, rings } of drawn) {
    const family = familyOf(kind)
    if (kind === 'crossing') lines.crosswalks.push(...rings)
    if (!family) continue
    for (const ring of rings) {
      let open: XY[] = []
      const close = () => {
        if (open.length > 1) lines[family].push(open)
        open = []
      }
      for (let i = 1; i < ring.length; i++) {
        const [a, b] = [ring[i - 1], ring[i]]
        const run = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (run < 0.01) continue
        const [ox, oz] = [((a[1] - b[1]) / run) * BESIDE, ((b[0] - a[0]) / run) * BESIDE]
        const count = Math.ceil(run / PACE)
        const spot = (k: number): XY => [a[0] + ((b[0] - a[0]) * k) / count, a[1] + ((b[1] - a[1]) * k) / count]
        for (let k = 0; k < count; k++) {
          const [x, z] = spot(k + 0.5)
          const sides = [familyOf(kindAt(x + ox, z + oz)), familyOf(kindAt(x - ox, z - oz))]
          if ((sides[0] === family) === (sides[1] === family)) {
            close()
            continue
          }
          if (!open.length) open.push(spot(k))
          open.push(spot(k + 1))
        }
      }
      close()
    }
  }
  return lines
}

const kinds: Record<CampusPhotoEdge['kind'], LineLayer> = {
  corner: 'buildings',
  roofline: 'buildings',
  window: 'openings',
  door: 'openings',
  railing: 'railings',
}
/** A prepared line goes with a cut that takes any of these. */
const cutWith: Record<CampusPhotoEdge['kind'], SurfaceKind[]> = {
  corner: ['wall'],
  roofline: ['wall', 'edge'],
  window: ['glass', 'frame'],
  door: ['glass', 'frame'],
  railing: ['rail'],
}
/** Metres: a shorter line of a building's shell, or of what stands outside, is a detail. */
const SHELL_LINE = 0.4

/**
 * The lines of each building, with what `outside/` adds to them and takes away: the main ones' as they were prepared,
 * the other two's from their plain shells.
 */
function buildingLines(): CampusLines {
  const lines = new Map<LineLayer, Place[][]>()
  const add = (layer: LineLayer, line: Place[]) => {
    const list = lines.get(layer)
    if (list) list.push(line)
    else lines.set(layer, [line])
  }
  const place = (venue: Venue, base: number, [x, y, z]: ArrayLike<number> & Iterable<number>): Place => {
    const [east, south] = campusSpot(venue, [x, z])
    return [east, base + y, south]
  }
  const main = outsideOf('main')
  const left = lineCutter(main, 'simple')
  for (const { kind, a, b } of campusPhotoEdges())
    for (const line of left(a, b, cutWith[kind]))
      if (Math.hypot(...line[0].map((v, k) => v - line[1][k])) > 0.1)
        add(
          kinds[kind],
          line.map((end) => place('main', grid.floor1, end)),
        )
  for (const [layer, own] of outsideLines([...main, ...outsideOf('site')], SHELL_LINE))
    for (let i = 0; i < own.length; i += 6)
      add(layer, [place('main', grid.floor1, own.subarray(i, i + 3)), place('main', grid.floor1, own.subarray(i + 3, i + 6))]) // prettier-ignore
  for (const venue of ['11', '14'] as const) {
    const { positions, indices } = withOutside(campusShells[venue], outsideOf(venue), 'simple')
    const corners = new Float32Array(3 * indices.length)
    indices.forEach((at, i) => corners.set(positions.subarray(3 * at, 3 * at + 3), 3 * i))
    const own = creases(corners, SHELL_LINE)
    const base = storeyElevation(`${venue}-1`)
    for (let i = 0; i < own.length; i += 6)
      add('buildings', [place(venue, base, own.subarray(i, i + 3)), place(venue, base, own.subarray(i + 3, i + 6))])
  }
  return Object.fromEntries([...lines].map(([layer, list]) => [layer, lineList(list)]))
}

export function outdoorLines(ground: WalkGround, shapes: Shapes, curbs: CampusCurbs): CampusLines {
  /** A line on the ground, in pieces where the survey has no height. */
  const laid = (line: readonly XY[], over = OVER): Place[][] => {
    const out: Place[][] = [[]]
    for (const [x, z] of line) {
      const height = ground.at(placeOf(x, z))
      if (Number.isNaN(height)) out.push([])
      else out[out.length - 1].push([x, height + over, z])
    }
    return out
  }
  const { roads, paths, crosswalks } = groundEdges(shapes)
  return {
    paths: lineList(paths.flatMap((line) => laid(line))),
    roads: lineList(roads.flatMap((line) => laid(line))),
    crosswalks: lineList(crosswalks.flatMap((line) => laid(line))),
    curbs: lineList(
      curbs.curbs.map((curb) =>
        curbPoints(curb).flatMap(({ at, height }): Place[] => {
          const base = ground.at(at)
          const [x, z] = metres.at(at)
          return Number.isNaN(base) ? [] : [[x, base + Math.max(height, OVER), z]]
        }),
      ),
    ),
    stairs: lineList(
      flightLines(standingGrounds).map((line) =>
        line.map(([lng, lat, height]): Place => {
          const [x, z] = metres.at([lng, lat])
          return [x, height, z]
        }),
      ),
    ),
    ...buildingLines(),
  }
}

/** Metres: an indoor line shorter than this is a detail of the drawing. */
const WALL_LINE = 0.9
/** Metres: the least and the most that one step goes up, and the narrowest flight. */
const RISER = [0.1, 0.22]
const FLIGHT = 0.6

/** The edges of a floor's walls and halls, and of the steps that go off it. */
export function indoorLines(parts: readonly Part[]): CampusLines {
  const walls: Place[][] = []
  const stairs = new Map<string, Place[]>()
  for (const { id, positions: p } of parts) {
    if (id === 'walls' || id === 'halls' || id === 'doors') walls.push(...(longCreases(p, WALL_LINE) as Place[][]))
    if (id !== 'floor' && id !== 'halls') continue
    // The upper edge of what stands upright and is as high as a step.
    for (let i = 0; i < p.length; i += 9) {
      const corners = [0, 3, 6].map((k): Place => [p[i + k], p[i + k + 1], p[i + k + 2]])
      const top = Math.max(...corners.map(([, y]) => y))
      const rise = top - Math.min(...corners.map(([, y]) => y))
      if (rise < RISER[0] || rise > RISER[1]) continue
      const edge = corners.filter(([, y]) => top - y < 0.005)
      if (edge.length !== 2 || Math.hypot(edge[0][0] - edge[1][0], edge[0][2] - edge[1][2]) < FLIGHT) continue
      const [[ax, , az], [bx, , bz], [cx, , cz]] = corners
      if (Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az)) > 0.002) continue
      const key = edge.map((end) => end.map((v) => Math.round(v * 20)).join()).sort().join('|') // prettier-ignore
      stairs.set(key, edge)
    }
  }
  return { walls: lineList(walls), stairs: lineList(stairs.values()) }
}
