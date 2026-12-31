/**
 * The inside of the campus in real materials: what "Real materials" in the Basemap menu does to a floor.
 *
 * `dressFloor` takes the scene of the simple drawing and gives each of its colours a material from
 * `indoor-materials.json`. The simple drawing raises every room as a block of its use's colour. Here the rooms
 * become floors between their walls. Loaded only when the choice is made. No DOM and no map.
 */
import { runToCompletion } from '../dev-forestry-roads/cooperative'
import ground from './campus-ground.json'
import data from './indoor-materials.json'
import hallData from './indoor-halls.json'
import { floorVertex, type FloorLook } from './floorMesh'
import { awayFrom, between, covers, fromHall, shownParts, toHall, within, type Hall } from './hallFrames'
import { hallMeshSteps, planOf, type Upright } from './hallMesh'
import { indoorColour, indoorRow, indoorTable, materialOf, type Rgb } from './indoorPalette'
import { storeyElevation, venueOf, type DisplayFloor, type Frame } from './mapFloors'
import { patternShader } from './materialPatterns'
import { PAUSE } from './pause'
import { drawnRgb } from './presentation'
import type { RoomAreas } from './roomAreas'

export { legendColour } from './indoorPalette'

const blockSides = new Set(data.blockSides.map((hex) => parseInt(hex, 16)))
const isRoomFloor = (colour: number) => data.roomFloors.includes(materialOf(colour) ?? '')

export const halls = shownParts(hallData.halls as unknown as Hall[])
const WALL_SIDE = 0xa3a3a0

/** How far a room's block stands above its floor. What is left keeps the tint clear of the slab. */
const RISE = 0.575
/** Below that floor, in metres, so that no line of light shows under a wall. */
const UNDER = 0.02
/** Over anything the drawing puts at the same height, under a hall's own floor. */
const ROOM_ORDER = 6
/** The way the campus's buildings run in the drawing's own plan, so that tiles and joints follow the walls. */
export const GRID = (73.68 * Math.PI) / 180

/** From the map's own square to metres along and across the buildings. */
export function planMetres(frame: Frame, turn: number): [number, number, number, number] {
  const [zx, zy] = frame.put(0, 0, 0)
  const [ax, ay] = frame.put(1, 0, 0)
  const [bx, by] = frame.put(0, 1, 0)
  const [a, b, c, d] = [ax - zx, ay - zy, bx - zx, by - zy]
  const size = a * d - b * c
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  // The inverse of the two axes, then a turn. Columns, as WebGL reads them.
  const [p, q, r, s] = [d / size, -b / size, -c / size, a / size]
  return [cos * p + sin * q, -sin * p + cos * q, cos * r + sin * s, -sin * r + cos * s]
}

/** How much light a face gets by the way it looks. The halls have theirs in their colours. */
const lightShader = `
  float lightOn(vec3 n){ return abs(n.z)>.75 ? 1. : .86+.1*n.x*n.x-.08*n.y*n.y; }`

const vertex = floorVertex(
  `in float kind; uniform mat2 plan; uniform float metre; out vec3 at; flat out int row;`,
  `at = vec3(plan * position.xy, position.z / metre); row = int(kind + .5);`,
)
/** Five degrees, for the way that a wall runs. Hardly any wall runs 1.5 degrees off one of them, where a step ends. */
const STEP = (Math.PI / 36).toFixed(6)

const fragment = `#version 300 es
precision highp float; in vec3 tint; in vec3 at; flat in int row;
uniform float alpha; uniform vec4 looks[${indoorTable.length / 4}]; out vec4 result;
${patternShader}
${lightShader}
void main(){
  vec3 colour = tint;
  // The drawing has no normals. A flat face's is across the way it changes from pixel to pixel.
  vec3 n = cross(dFdx(at), dFdy(at));
  float size = length(n);
  n = size > 0. ? n / size : vec3(0., 0., 1.);
  // Clear of 45 degrees, which is how steep the glazed walk is.
  bool level = abs(n.z) > .75;
  // That way is not quite the same at every pixel, and the drawing's middle can be 200 m off: a line would break up
  // into dots. In steps, one face has one way.
  float turn = (floor(atan(n.x, -n.y) / ${STEP} - .3) + .8) * ${STEP};
  vec2 along = vec2(cos(turn), sin(turn));
  vec2 place = level ? at.xy : vec2(dot(at.xy, along), at.z);
  vec3 drawn = pattern(tint, place, looks[row]);
  if (row > 0) colour = drawn * lightOn(n);
  result = vec4(min(colour, 1.) * alpha, alpha);
}`

/** Rooms as floors: their outlines, names and what a tap hits come down with them. */
function lowerRooms(rooms: RoomAreas, by: number): RoomAreas {
  // Rooms that share an outline have to go on sharing it.
  type Ring = [number, number, number][]
  const moved = new Map<Ring[], Ring[]>()
  const lower = (rings: Ring[]) => {
    let result = moved.get(rings)
    if (!result) {
      result = rings.map((ring) => ring.map(([x, y, z]) => [x, y, z - by]))
      moved.set(rings, result)
    }
    return result
  }
  return new Map(
    [...rooms].map(([id, area]) => {
      if (area.bottom === undefined || area.locker) return [id, area]
      const { rings, height, anchor, groupRings } = area
      return [
        id,
        {
          ...area,
          rings: lower(rings),
          height: height - by,
          bottom: undefined,
          ...(anchor && { anchor: [anchor[0], anchor[1], anchor[2] - by] as [number, number, number] }),
          ...(groupRings && { groupRings: lower(groupRings) }),
        },
      ]
    }),
  )
}

const picketRow = indoorRow('steel-rail')
/** Which triangles are those parts of the drawing's railings that `glassRails` takes away. */
function picketsOf(own: Hall[], storey: string, positions: Float32Array, frame: Frame) {
  const rails = own.flatMap((hall) =>
    (hall.glassRails ?? []).filter(({ floors }) => floors.includes(storey)).map((rail) => ({ hall, ...rail })),
  )
  if (!rails.length) return undefined
  const inPlan = planOf(frame)
  const topRail = Math.max(ground.floor1, storeyElevation(storey as DisplayFloor['storey'])) + 1
  return (...corners: number[]) => {
    const places = corners.map((v) => inPlan(positions[3 * v], positions[3 * v + 1]))
    const upright =
      Math.min(...corners.map((v) => positions[3 * v + 2])) < topRail * frame.metre &&
      places.every(([x, z]) => Math.hypot(x - places[0][0], z - places[0][1]) < 0.1)
    return rails.some(({ hall, line, posts }) => {
      if (posts && !upright) return false
      const spots = places.map((place) => toHall(hall, ...place))
      if (spots.some((at) => awayFrom(line, at) > 0.1)) return false
      return !posts?.some(([t, u]) => Math.hypot(spots[0][0] - t, spots[0][1] - u) < 0.09)
    })
  }
}

/** Moves the steps of the drawing that a hall has at other heights. */
function* raiseSteps(own: Hall[], positions: Float32Array, frame: Frame) {
  const inPlan = planOf(frame)
  for (const hall of own)
    for (const { area, heights } of hall.steps ?? [])
      for (let i = 0; i < positions.length; i += 3) {
        if (i % PAUSE === 0) yield
        const h = positions[i + 2] / frame.metre - ground.floor1
        const step = heights.find(([drawn]) => Math.abs(h - drawn) < 0.01)
        if (step && covers(hall, area, toHall(hall, ...inPlan(positions[i], positions[i + 1]))))
          positions[i + 2] = (ground.floor1 + step[1]) * frame.metre
      }
}

const stepRows = new Set(['stair-tread', 'stair-riser'].map(indoorRow))
/** Moves the steps of the drawing that a hall has elsewhere, and not the floors and walls beside them. */
function* moveSteps(own: Hall[], storey: string, positions: Float32Array, kinds: Uint8Array, frame: Frame) {
  const inPlan = planOf(frame)
  for (const hall of own)
    for (const { floors, area, along, up } of hall.flights ?? []) {
      if (!floors.includes(storey)) continue
      for (let i = 0; i < kinds.length; i++) {
        if (i % PAUSE === 0) yield
        if (!stepRows.has(kinds[i])) continue
        const [t, u] = toHall(hall, ...inPlan(positions[3 * i], positions[3 * i + 1]))
        if (!covers(hall, area, [t, u])) continue
        const [x, y] = frame.put(...fromHall(hall, between(along, t), u), 0)
        positions[3 * i] = x
        positions[3 * i + 1] = y
        const h = positions[3 * i + 2] / frame.metre - ground.floor1
        positions[3 * i + 2] = (ground.floor1 + between(up, h)) * frame.metre
      }
    }
}

/** `scene` in its light colours, which say what each face is. */
export const dressFloor = <Scene extends DisplayFloor>(scene: Scene, dark: boolean) =>
  runToCompletion(dressFloorSteps(scene, dark))
export function* dressFloorSteps<Scene extends DisplayFloor>(scene: Scene, dark: boolean): Generator<void, Scene> {
  const { frame, colours: drawn, indices, depth = 0, rooms } = scene
  const by = RISE * frame.metre
  const near = 0.004 * frame.metre
  const tops = [
    ...new Set([...rooms.values()].filter((a) => a.bottom !== undefined && !a.locker).map((a) => a.height)),
  ].filter((height, i, all) => all.findIndex((other) => Math.abs(other - height) < near) === i)
  const onTop = (height: number) => tops.some((top) => Math.abs(top - height) < near)

  const count = drawn.length / 3
  const positions = scene.positions.slice()
  const colours = new Uint8Array(drawn.length)
  const kinds = new Uint8Array(count)
  const keys = new Uint32Array(count)
  const seen = new Map<number, { row: number; rgb: Rgb }>()
  for (let i = 0; i < count; i++) {
    if (i % PAUSE === 0) yield
    const r = drawn[3 * i]
    const g = drawn[3 * i + 1]
    const b = drawn[3 * i + 2]
    const key = (r << 16) | (g << 8) | b
    keys[i] = key
    let look = seen.get(key)
    if (!look) {
      const name = materialOf(key)
      look = name ? { row: indoorRow(name), rgb: indoorColour(name, dark) } : { row: 0, rgb: drawnRgb([r, g, b], dark) }
      seen.set(key, look)
    }
    kinds[i] = look.row
    colours[3 * i] = look.rgb[0]
    colours[3 * i + 1] = look.rgb[1]
    colours[3 * i + 2] = look.rgb[2]
  }

  // Its colour can mean something else indoors, and the parts of rooms are found by theirs.
  scene.own?.materials.forEach((name, k) => {
    if (!name) return
    const i = scene.own!.first + k
    keys[i] = 0
    kinds[i] = indoorRow(name)
    colours.set(indoorColour(name, dark), 3 * i)
  })

  const main = venueOf(scene.storey) === 'main'
  const inPlan = planOf(frame)
  const own = halls.filter((hall) => scene.storey in hall.floors)
  yield
  yield* raiseSteps(own, positions, frame)
  yield* moveSteps(own, scene.storey, positions, kinds, frame)
  const picket = picketsOf(own, scene.storey, positions, frame)

  const lowered = new Uint8Array(count)
  const feet = new Uint8Array(count)
  const kept = new Uint32Array(indices.length)
  let write = 0
  let asked = 0
  const ends = [scene.common, scene.plain]
  for (let i = 0; i < indices.length; i += 3) {
    if (i % PAUSE === 0) yield
    if (i === scene.common) ends[0] = write
    if (i === scene.plain) ends[1] = write
    const a = indices[i]
    const b = indices[i + 1]
    const c = indices[i + 2]
    if (i >= depth) {
      const low = Math.min(positions[3 * a + 2], positions[3 * b + 2], positions[3 * c + 2])
      const high = Math.max(positions[3 * a + 2], positions[3 * b + 2], positions[3 * c + 2])
      if (high - low < near) {
        if (isRoomFloor(keys[a]) && onTop(high)) lowered[a] = lowered[b] = lowered[c] = 1
      } else if (blockSides.has(keys[a]) && high - low < 0.63 * frame.metre && onTop(high)) continue
      // Where a room's block stands against a wall, the drawing has only what shows of the wall over it.
      else if (keys[a] === WALL_SIDE && high - low < 0.05 * frame.metre && onTop(low))
        for (const v of [a, b, c]) if (positions[3 * v + 2] - low < near) feet[v] = 1
      if (picket && kinds[a] === picketRow) {
        // Each is held against every railing.
        if (++asked % 32 === 0) yield
        if (picket(a, b, c)) continue
      }
    }
    kept[write++] = a
    kept[write++] = b
    kept[write++] = c
  }
  if (scene.common === indices.length) ends[0] = write
  if (scene.plain === indices.length) ends[1] = write
  // A lowered room can lie a centimetre over the slab, which from far away needs the drawing's own depth order.
  const depthOrder = scene.depthOrder?.slice() ?? new Int8Array(count)
  for (let i = 0; i < count; i++)
    if (lowered[i]) {
      positions[3 * i + 2] -= by
      depthOrder[i] = ROOM_ORDER
    } else if (feet[i]) positions[3 * i + 2] -= by + UNDER * frame.metre

  // Some of what the drawing has already is in a hall's own materials: its stair and its railings.
  for (const hall of own)
    for (const { area, materials } of hall.swaps ?? []) {
      const swaps = new Map(
        Object.entries(materials).map(([from, to]) => [
          indoorRow(from),
          { row: indoorRow(to), rgb: indoorColour(to, dark) },
        ]),
      )
      for (let i = 0; i < count; i++) {
        if (i % PAUSE === 0) yield
        const swap = swaps.get(kinds[i])
        if (!swap || !covers(hall, area, toHall(hall, ...inPlan(positions[3 * i], positions[3 * i + 1])))) continue
        kinds[i] = swap.row
        colours.set(swap.rgb, 3 * i)
      }
    }
  // Floor 1's drawing starts a metre under its own floor.
  const base = Math.max(ground.floor1, storeyElevation(scene.storey))
  function* uprights(hall: Hall): Generator<void, Upright[]> {
    const walls: Upright[] = []
    for (let i = depth; i < ends[1]; i += 3) {
      if ((i - depth) % PAUSE === 0) yield
      if (keys[kept[i]] !== WALL_SIDE) continue
      const corners = [kept[i], kept[i + 1], kept[i + 2]]
      const high = Math.max(...corners.map((v) => positions[3 * v + 2]))
      // Each upright side is two triangles, and one of them has its whole upper edge.
      const [a, b] = corners.filter((v) => high - positions[3 * v + 2] < near)
      if (b === undefined) continue
      const at = (v: number) => toHall(hall, ...inPlan(positions[3 * v], positions[3 * v + 1]))
      const top = high / frame.metre - ground.floor1 - hall.floors[scene.storey]
      if (within(hall.extent, at(a), 3)) walls.push({ a: at(a), b: at(b), top })
    }
    return walls
  }
  const look: FloorLook = {
    shaders: [vertex, fragment],
    kinds,
    setUp(gl, program) {
      gl.uniformMatrix2fv(gl.getUniformLocation(program, 'plan'), false, planMetres(frame, main ? GRID : 0))
      gl.uniform1f(gl.getUniformLocation(program, 'metre'), frame.metre)
      gl.uniform4fv(gl.getUniformLocation(program, 'looks'), indoorTable)
    },
    halls: yield* hallMeshSteps(own, scene.storey, base, frame, dark, uprights, {
      shader: patternShader,
      table: indoorTable,
      row: indoorRow,
      colour: indoorColour,
    }),
  }
  return {
    ...scene,
    positions,
    colours,
    depthOrder,
    indices: kept.slice(0, write),
    common: ends[0],
    plain: ends[1],
    rooms: lowerRooms(rooms, by),
    labels: scene.labels.map((label) =>
      onTop(label.at[2]) && !rooms.get(label.id)?.locker
        ? { ...label, at: [label.at[0], label.at[1], label.at[2] - by] as [number, number, number] }
        : label,
    ),
    look,
  }
}
