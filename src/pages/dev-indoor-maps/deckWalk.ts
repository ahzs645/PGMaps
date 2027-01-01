import { coloredVertexLayer } from '@/lib/geo/coloredVertexLayer'
import { modelMetres, pixel } from './alignment'
import { deckCorners as via, originalFit } from './deckTrace'
import { deckElevation, storeyElevation, type Frame, type Storey } from './mapFloors'
import { maxEntranceGap, type Entrance } from './entrances'
import { labDoor, forestryStop } from './facilityRoutes'
import { approach as sportPath } from './sportCentre'
import campusGround from './campus-ground.json'
import { northDeck, southDeck } from './outdoorVisibility'
import { outdoorStairs, terraceWalks } from './campusPaths'
import { campusPalette } from './presentation'
import { overPlaza, plazaRise } from './upperPlaza'
import type { Stop, Walking, XY } from './walking'

const mix = ([x, z]: XY, [u, v]: XY, t: number): XY => [x + (u - x) * t, z + (v - z) * t]

interface Approach {
  start: XY
  /** Local X/Z metres from the slab edge to the end of this line. */
  points: XY[]
  /** Estimated rise from the approach to the deck before terrain arrives. */
  rise: number
  /** Stair heights above the court, starting at the first tread. */
  heights?: number[]
  /** It starts on the deck too, this far over it. */
  foot?: number
}

export function deckWalk({ busLoopEntry, walks, point, onEdge }: Walking, fit = originalFit) {
  const entry = busLoopEntry.split?.edge
  if (!entry?.sourceRoute) return undefined
  const local = (node: string): XY => modelMetres(originalFit.inverse(point(node))!)
  const place = ([x, z]: XY) => fit.forward(pixel(x, z))
  const approaches: Approach[] = []
  const segments = new Map<string, XY[]>()
  const nodes = new Map<string, XY>()
  const byId = new Map(walks.edges.map((e) => [e.id, e]))
  const add = (ids: string[], rise: number, reverse = false, heights?: number[]) => {
    // Leave the whole approach with the ground traces if a link is absent.
    if (!ids.length || !ids.every((id) => byId.has(id))) return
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
    approaches.push({ start, points, rise, heights })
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
  add(northDeck, 0, true)
  // The south end includes the short J25 link back to L11.
  add(southDeck, 0.2)

  for (const [route, heights] of outdoorStairs) {
    const ids = walks.edges.filter((e) => e.sourceRoute === route).map((e) => e.id)
    if (ids.length === heights.length) add(ids, heights.at(-1)!, false, heights)
  }

  for (const route of terraceWalks) {
    const ids = walks.edges.filter((e) => e.sourceRoute === route).map((e) => e.id)
    const count = approaches.length
    add(ids, 0)
    if (approaches.length > count) approaches[count].foot = plazaRise(local(byId.get(ids[0])!.from))
  }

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
  // The bus loop transfer splits the first approach before it reaches
  // the slab. Use its fraction of that first strip for the vertical join.
  const ramp = segments.get(entry.id)
  const first = ramp && pieces(ramp)[0]
  const busRamp = first &&
    approaches[0] && {
      approach: approaches[0],
      fraction: Math.min(1, busLoopEntry.split!.t / first.size),
    }
  return { approaches, segments, pin, pick, busRamp }
}
export type DeckWalk = NonNullable<ReturnType<typeof deckWalk>>

/** Join the last stretch of ground and the terrace in a single triangle
 * strip. Each shared cross-section is perpendicular to the angle bisector. */
export function walkStrip(frame: Frame, walk: Approach, deck: number, ground: number) {
  const points = [
    frame.locate(walk.start, walk.foot === undefined ? ground : deck + walk.foot),
    ...(walk.heights
      ? walk.points.map(([x, z], i) => frame.put(x, z, deck - walk.rise + walk.heights![i]))
      : overPlaza(walk.points).map(([x, z, up]) => frame.put(x, z, deck + up))),
  ]
  return pathStrip(frame, points)
}

function pathStrip(frame: Frame, points: number[][]) {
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
  const rising = strips.filter((_, i) => walk.approaches[i].foot === undefined)
  const approach = new Float32Array(rising.length * 36)
  const paving = new Float32Array(strips.reduce((size, strip) => size + strip.length, 0))
  let next = 0
  for (const [i, strip] of rising.entries()) approach.set(strip.subarray(0, 36), i * 36)
  for (const strip of strips) {
    paving.set(strip, next)
    next += strip.length
  }
  return {
    ground: walkLayer('unbc-walk-approaches', frame, approach, dark, offset, true, opacity),
    deck: walkLayer('unbc-deck-walk', frame, paving, dark, offset, false, opacity),
  }
}

/** Outdoor portion only, from the drawn trail node to the exterior sill.
 * Keep indoor turns in the itinerary. A door may sit on a split slab. */
export type DoorWalk = {
  storey: Storey
  path: XY[]
  sill: number
  onDeck?: boolean
  /** Metres over the deck where it starts, on the upper plaza. */
  rise?: number
  ramp?: DeckWalk['busRamp']
  edges?: string[]
}

// Where a short spur ends at the door, carry the slope back along it.
// Stopping at the first junction preserves shared walks and tap positions.
function approachSpur(row: Entrance, { walks, curves, point }: Walking) {
  const edges: string[] = []
  const points: XY[] = []
  let node = row.target
  let length = 0
  while (length < 12) {
    const connected = walks.edges.filter((e) => e.from === node || e.to === node)
    if (connected.length !== (edges.length ? 2 : 1)) break
    const edge = connected.find((e) => !edges.includes(e.id))
    if (!edge || edge.sourceRoute !== row.trail || edge.lengthMetres > 35) break
    const line = curves.get(edge.id) ?? [point(edge.from), point(edge.to)]
    const forward = edge.to === node
    points.unshift(...(forward ? line : [...line].reverse()).slice(0, -1))
    edges.push(edge.id)
    length += edge.lengthMetres
    node = forward ? edge.from : edge.to
  }
  return { points, edges }
}

export function doorWalks(rows: Entrance[], network: Walking, deck: DeckWalk) {
  const paths: DoorWalk[] = []
  for (const row of rows) {
    if (!row.sill || row.gap > maxEntranceGap || row.levelAgrees === false) continue
    const { points, edges } = approachSpur(row, network)
    const path = [...points, deck.pin(row.stop), ...row.approach.slice(row.sill, -1).reverse()]
    const onDeck = row.trail === 'L11' || terraceWalks.includes(row.trail) || row.trail === 'W103'
    paths.push({
      storey: row.floor,
      path,
      sill:
        campusGround.floor1 + row.height + (onDeck ? plazaRise(modelMetres(originalFit.inverse(path.at(-1)!)!)) : 0),
      onDeck,
      rise: onDeck ? plazaRise(modelMetres(originalFit.inverse(path[0])!)) : 0,
      ramp: row.stop.split && deck.busRamp,
      edges,
    })
  }
  paths.push(
    { storey: '11-1', path: [forestryStop(network).coordinate, labDoor], sill: storeyElevation('11-1') },
    { storey: '14-2', path: sportPath, sill: storeyElevation('14-2') },
  )
  return paths
}

export function doorStrip(frame: Frame, walk: DoorWalk, start: number) {
  const points = walk.path.map((at) => frame.locate(at, 0))
  let length = 0
  const distances = points.map(([x, y], i) => {
    if (i) length += Math.hypot(x - points[i - 1][0], y - points[i - 1][1])
    return length
  })
  const top = walk.sill + 0.025
  for (const [i, p] of points.entries()) {
    p[2] = frame.metre * (start + ((top - start) * distances[i]) / length)
  }
  return pathStrip(frame, points)
}

export function walkLayer(
  id: string,
  frame: Frame,
  vertices: Float32Array,
  dark: boolean,
  offset: () => number,
  ground: boolean,
  opacity?: () => number,
) {
  const rgb = campusPalette(dark)
    .path.slice(1)
    .match(/../g)!
    .map((c) => parseInt(c, 16) / 255)
  return coloredVertexLayer({
    id,
    origin: frame.origin,
    vertices,
    opacity,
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
}
