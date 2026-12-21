import { coloredVertexLayer } from '@/lib/geo/coloredVertexLayer'
import { fitCampus, modelMetres, original, pixel } from './alignment'
import { deckElevation, type Frame } from './mapFloors'
import { campusPalette } from './presentation'
import type { Stop, Walking, XY } from './walking'

const originalFit = fitCampus(original)
const mix = ([x, z]: XY, [u, v]: XY, t: number): XY => [x + (u - x) * t, z + (v - z) * t]

interface Approach {
  start: XY
  /** Local X/Z metres from the slab edge to the end of this line. */
  points: XY[]
  /** Estimated rise from the approach to the deck before terrain arrives. */
  rise: number
}

// The walking graph is fixed to the original alignment. Follow the exposed
// Revit paving when displaying it, including after a corner adjustment.
const bends: Record<string, XY> = {
  n0259: [-6.55, -49.65], // inside the 08 parapet
  n0315: [-22.02, 48.93], // L18 enters the deck north of the 07 lecture theatre
  n0314: [-19.28, 45.6],
  n0313: [-8.53, 42.45],
  n0330: [0.03, 101.76], // south approach, outside the 06 lobby
  n0331: [6.6, 93.8],
  n0332: [12.1, 98.55],
}
// Intermediate points affect only the line, without creating routing nodes.
const via: Record<string, XY[]> = {
  e0236: [[15.60226, 109.32]], // slab edge 5.85 m beyond the City outline
  e0318: [
    [10.8, 93.75],
    [11.75, 94.8],
  ], // clear the 06 vestibule and its return
}

export function deckWalk({ busLoopEntry, walks, point, onEdge }: Walking, fit = originalFit) {
  const entry = busLoopEntry.split?.edge
  if (!entry?.sourceRoute) return undefined
  const local = (node: string): XY => bends[node] ?? modelMetres(originalFit.inverse(point(node))!)
  const place = ([x, z]: XY) => fit.forward(pixel(x, z))
  const approaches: Approach[] = []
  const segments = new Map<string, XY[]>()
  const nodes = new Map<string, XY>()
  const byId = new Map(walks.edges.map((e) => [e.id, e]))
  const add = (ids: string[], rise: number, reverse = false) => {
    // Leave the whole approach with the ground traces if a link is absent.
    if (!ids.every((id) => byId.has(id))) return
    const points: XY[] = []
    const first = byId.get(ids[0])!
    const start = point(reverse ? first.to : first.from)
    for (const id of ids) {
      const { from, to } = byId.get(id)!
      const path = [...(via[id] ?? []), local(reverse ? from : to)]
      const line = [points.length ? place(points.at(-1)!) : start, ...path.map(place)]
      points.push(...path)
      if (reverse) line.reverse()
      segments.set(id, line)
      nodes.set(from, line[0])
      nodes.set(to, line.at(-1)!)
    }
    approaches.push({ start, points, rise })
  }

  const mainWalk = [entry.id]
  let last = entry.to
  for (const edge of walks.edges) {
    if (edge.sourceRoute !== entry.sourceRoute || edge.from !== last) continue
    mainWalk.push(edge.id)
    last = edge.to
  }
  add(mainWalk, 0.5)
  // L18 runs away from L11 at the north end. Build the strip from
  // ground to deck there too, but keep click positions in graph order.
  add(['e0302', 'e0301', 'e0300', 'e0299'], 0, true)
  // The south end includes the short J25 link back to L11.
  add(['e0316', 'e0317', 'e0318', 'e0340'], 0.2)

  // Preserve the original distance and direction along each routing edge
  // even where the visible trace bends. The pinned node and its route stay
  // on the graph. Only the corresponding on-screen point moves.
  const { x_m_per_degree: mx, y_m_per_degree: my } = walks.projection
  const length = (a: XY, b: XY) => Math.hypot((b[0] - a[0]) * mx, (b[1] - a[1]) * my)
  const pieces = (line: XY[]) => {
    const lengths = line.slice(1).map((b, i) => length(line[i], b))
    const total = lengths.reduce((a, b) => a + b, 0)
    let start = 0
    return lengths.map((d, i) => {
      const part = { a: line[i], b: line[i + 1], start, size: d / total }
      start += part.size
      return part
    })
  }
  const pick = (id: string, at: XY) => {
    const line = segments.get(id)
    if (!line) return onEdge(id, at)
    const edge = byId.get(id)!
    let best = Infinity,
      fraction = 0
    for (const { a, b, start, size } of pieces(line)) {
      const dx = (b[0] - a[0]) * mx,
        dy = (b[1] - a[1]) * my
      const t = Math.max(0, Math.min(1, ((at[0] - a[0]) * mx * dx + (at[1] - a[1]) * my * dy) / (dx * dx + dy * dy)))
      const distance = length(at, mix(a, b, t))
      if (distance < best) {
        best = distance
        fraction = start + size * t
      }
    }
    return onEdge(id, mix(point(edge.from), point(edge.to), fraction))
  }
  const pin = ({ node, split, coordinate, marker }: Stop) => {
    if (!split) return nodes.get(node) ?? coordinate
    const line = segments.get(split.edge.id)
    if (!line) return marker ?? coordinate
    const t = split.t
    for (const { a, b, start, size } of pieces(line)) {
      if (t <= start + size) return mix(a, b, (t - start) / size)
    }
    return line.at(-1)!
  }
  return { approaches, segments, pin, pick }
}
export type DeckWalk = NonNullable<ReturnType<typeof deckWalk>>

/** Join the last stretch of ground and the terrace in a single triangle
 * strip. Each shared cross-section is perpendicular to the angle bisector. */
export function walkStrip(frame: Frame, walk: Approach, deck: number, ground: number) {
  const points = [frame.locate(walk.start, ground), ...walk.points.map(([x, z]) => frame.put(x, z, deck))]
  const normal = (a: number[], b: number[]): XY => {
    const dx = b[0] - a[0],
      dy = b[1] - a[1]
    const length = Math.hypot(dx, dy)
    return [dy / length, -dx / length]
  }
  const sides = points.map((p, i) => {
    const before = i ? normal(points[i - 1], p) : normal(p, points[1])
    const after = i + 1 < points.length ? normal(p, points[i + 1]) : before
    const scale = frame.metre / (1 + before[0] * after[0] + before[1] * after[1])
    const side = (s: number) => [
      p[0] + s * scale * (before[0] + after[0]),
      p[1] + s * scale * (before[1] + after[1]),
      p[2],
      s,
      0,
      0,
    ]
    return [side(1), side(-1)]
  })
  const vertices = new Float32Array((points.length - 1) * 36)
  for (let i = 1; i < points.length; i++) {
    const [a, b] = sides[i - 1],
      [c, d] = sides[i]
    vertices.set([...a, ...b, ...c, ...c, ...b, ...d], (i - 1) * 36)
  }
  return vertices
}

/** Clip a wide strip to the same screen width as the surrounding map paths. */
export function deckLayers(
  frame: Frame,
  walk: DeckWalk,
  base: number | undefined,
  terrain: (at: XY) => number | null,
  dark: boolean,
  opacity: () => number,
  offset: () => number,
) {
  const height = deckElevation(base)
  // Replace terrain depth only on the ground approaches, before the shell
  // can occlude them. Then depth-test the complete lines against the model.
  // A diagonal joint at the slab edge can straddle both surfaces.
  const strips = walk.approaches.map((approach) =>
    walkStrip(frame, approach, height + 0.01, terrain(approach.start) || height - approach.rise),
  )
  const approach = new Float32Array(strips.length * 36)
  const paving = new Float32Array(strips.reduce((size, strip) => size + strip.length, 0))
  let next = 0
  for (const [i, strip] of strips.entries()) {
    approach.set(strip.subarray(0, 36), i * 36)
    paving.set(strip, next)
    next += strip.length
  }
  const rgb = campusPalette(dark)
    .path.slice(1)
    .match(/../g)!
    .map((c) => parseInt(c, 16) / 255)
  const layer = (id: string, vertices: Float32Array, ground: boolean) =>
    coloredVertexLayer({
      id,
      origin: frame.origin,
      vertices,
      opacity: ground ? undefined : opacity,
      offsetZ: () => offset() * frame.metre,
      replaceTerrain: ground ? [0, vertices.length / 6] : undefined,
      primitive: 'triangles',
      vertexShader: `#version 300 es
      in vec3 position; in vec3 color; uniform mat4 matrix; out float side;
      void main(){
        side=color.x;
        gl_Position=matrix*vec4(position,1.);
        gl_Position.z-=0.000001*gl_Position.w;
      }`,
      fragmentShader: `#version 300 es
      precision highp float; in float side; out vec4 result;
      void main(){
        float unit=length(vec2(dFdx(side),dFdy(side)));
        float edge=abs(side)/unit-${(1.25 * devicePixelRatio).toFixed(3)};
        if(edge>0.5)discard;
        vec3 casing=${dark ? 'vec3(0.043,0.122,0.133)' : 'vec3(1.)'};
        result=vec4(mix(vec3(${rgb.join(',')}),casing,smoothstep(-0.5,0.5,edge)),1.);
      }`,
    })
  return {
    ground: layer('unbc-walk-approaches', approach, true),
    deck: layer('unbc-deck-walk', paving, false),
  }
}
