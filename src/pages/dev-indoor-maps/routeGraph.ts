/**
 * The packaged route worker with our own changes to its walking network. The network is inside the worker's
 * text and it takes none from outside, so a changed copy is made of the text when a trip is asked for: the
 * file in the visitor package is never touched, and everything else about a route stays the visitor's own.
 * Each change must fit the text at exactly one place, or there is no copy. No DOM.
 */
import type { CampusFloor } from './campusRules'
import type { XZ } from './areaShape'
import { levelFloors } from './tripShape'

export interface GraphEdge {
  a: number
  b: number
  m: number
  k: string
  via?: number[][]
  sourceIndex: number
  door?: number | string
  gateEnd?: number | string
  flags?: (number | string)[]
  /** Its lift, stairs or ramp, as a position in `t`. */
  change?: number
}
export interface RouteGraph {
  v: [x: number, y: number, level: string][]
  e: GraphEdge[]
  t: { k: string; id: string; nativeId?: string; name: string }[]
  levels: Record<string, [id: number, height: number]>
  /** The building of each point. */
  buildings: string[]
  places: {
    key: string
    n: string
    d: number[]
    doors?: [vertex: number, door: number | null][]
    b?: string
    role?: string
    status?: string
  }[]
}
/** What is different in a copy. Positions are those of `e` with the added edges at its end. */
export interface GraphPatch {
  add: GraphEdge[]
  metres: [edge: number, metres: number][]
  flags: [edge: number, flag: string][]
  /** Points after its own, with their buildings, and the places that are at them. */
  spots?: { vertices: RouteGraph['v']; buildings: string[]; stops: RouteGraph['places'] }
}

const opening = 'var e=`'
const load = 'O(JSON.parse(e))'
export function readGraph(text: string): RouteGraph {
  const from = text.indexOf(opening) + opening.length
  const to = text.indexOf('`', from)
  const json = text.slice(from, to)
  if (from < opening.length || to < 0 || json.includes('\\')) throw Error('The route worker has changed.')
  const graph = JSON.parse(json) as RouteGraph
  if (![graph.v, graph.e, graph.t, graph.places].every(Array.isArray)) throw Error('The route worker has changed.')
  return graph
}

export function patchWorker(text: string, graph: RouteGraph, { add, metres, flags, spots }: GraphPatch): string {
  const count = `centralEdges:${graph.e.length}`
  const points = `vertices:${graph.v.length}`
  if ([load, count, points].some((part) => text.split(part).length !== 2)) throw Error('The route worker has changed.')
  const change =
    `(g=>{let p=${JSON.stringify({ add, metres, flags, spots })};g.e.push(...p.add);` +
    `for(let[i,m]of p.metres)g.e[i].m=m;for(let[i,f]of p.flags)g.e[i].flags=[...g.e[i].flags??[],f];` +
    `if(p.spots){g.v.push(...p.spots.vertices);g.buildings.push(...p.spots.buildings);g.places.push(...p.spots.stops)}return g})`
  return text
    .replace(count, () => `centralEdges:${graph.e.length + add.length}`)
    .replace(points, () => `vertices:${graph.v.length + (spots?.vertices.length ?? 0)}`)
    .replace(load, () => `O(${change}(JSON.parse(e)))`)
}

/** A path's feet as the drawings' metres, x and z down the plan. One placement serves every floor. */
export const planOf = ([x, y]: readonly number[]): XZ => [
  24.889167768316952 + 0.2923394515356641 * x - 0.0850931306227558 * y,
  83.85461515058753 - 0.0850880615901133 * x - 0.2923220490791323 * y,
]
/** The other way round: feet, y up the plan as in a path. */
export function feetOf([x, z]: XZ): XZ {
  const [ox, oz] = planOf([0, 0])
  const [ax, az] = planOf([1, 0])
  const [bx, bz] = planOf([0, 1])
  const [a, b, c, d] = [ax - ox, bx - ox, az - oz, bz - oz]
  const size = a * d - b * c
  return [((x - ox) * d - (z - oz) * b) / size, ((z - oz) * a - (x - ox) * c) / size]
}
export const floorOf = (graph: RouteGraph, vertex: number) =>
  levelFloors[graph.levels[graph.v[vertex][2]][0]] as CampusFloor
/** An edge's corners on the plan. */
export const lineOf = (graph: RouteGraph, { a, b, via = [] }: GraphEdge): XZ[] =>
  [graph.v[a], ...via, graph.v[b]].map((p) => planOf([Number(p[0]), -Number(p[1])]))
