import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import { simplifyPath } from '@/lib/library/geometry'
import { fitCampus, original } from '@/pages/dev-indoor-maps/alignment'
import { roofMaterial } from '@/pages/dev-indoor-maps/buildingMaterials'
import type { Campus, Outline } from '@/pages/dev-indoor-maps/campus'
import {
  facilityFloorScene,
  mainFloorScene,
  storeyElevation,
  storeyName,
  venueFrame,
  venueOf,
  washroomColour,
  type FloorLine,
  type FloorScene,
} from '@/pages/dev-indoor-maps/mapFloors'
import { lngLat } from '@/pages/dev-indoor-maps/mercator'
import { modelRooms } from '@/pages/dev-indoor-maps/modelNumbers'
import { drawingColours, drawnColour, selectedRoomColour } from '@/pages/dev-indoor-maps/presentation'
import { readDetails, readFacilityFloors } from '@/pages/dev-indoor-maps/roomAreas'
import { LIFTS_FROM, showsFrom, selectedRoomLabel } from '@/pages/dev-indoor-maps/roomLabels'
import type { JourneyFloors } from '@/pages/dev-indoor-maps/tripShape'
import cells from '@/pages/dev-indoor-maps/facility-cells.json?raw'
import facilities from '@/pages/dev-indoor-maps/facility-floors.json?raw'
import numbers from '@/pages/dev-indoor-maps/model-numbers.json?raw'
import pin from '@/pages/dev-indoor-maps/visitor.json'
import { isMainFloor, type Level, type XY } from './model'

const fit = fitCampus(original)
export const frameOf = (level: Level) => venueFrame(venueOf(level), fit)

export function visitorDrawing(bytes: Uint8Array) {
  return decodeOpenIndoorDrawing(bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes)
}

export function visitorNumbers(campus: Campus) {
  return modelRooms(JSON.parse(numbers), pin.sha256, campus.directory)
}

export function floorScene(
  campus: Campus,
  level: Level,
  drawings: Record<string, Uint8Array>,
  details?: Uint8Array,
  locations = visitorNumbers(campus),
) {
  const frame = frameOf(level)
  if (!isMainFloor(level)) {
    const packet = readFacilityFloors(JSON.parse(facilities), JSON.parse(cells))
    const floor = packet.buildings.flatMap((b) => b.floors).find((f) => f.id === level)
    if (!floor) throw Error('Missing facility floor.')
    return facilityFloorScene(level, floor, frame, false)
  }
  // The whole visitor archive, including these exact tile bytes, was already
  // checked in archive.ts. Verify that its supplemental room surfaces match.
  const expected = campus.manifest.floors?.find((f) => f.id === level)?.sha256
  if (!expected || !details || !drawings[level]) throw Error('Missing campus floor.')
  const rooms = locations.filter((room) => room.floor === level)
  return mainFloorScene(
    level,
    {
      ...visitorDrawing(drawings[level]),
      details: readDetails(details, expected, rooms),
    },
    campus.directory,
    frame,
    false,
  )
}

export type NativeFloor = {
  level: Level
  bounds: [number, number, number, number]
  /** Serialized once, off the native UI thread, in the local visitor document. */
  source: string
  anchors: Record<string, XY>
  titles: Record<string, string>
  footprints: Record<string, string>
  /** A public room-use area without a directory destination. */
  unlisted: Record<string, { at: XY; name: string }>
}
type NativeLine = { level: Level; path: XY[] }
export type NativeRoute = {
  lines: NativeLine[]
  thresholds: NativeLine[]
  steps: ((NativeLine & { arrival?: NativeLine }) | null)[]
  start?: NativeLine
  end?: NativeLine
}

export function nativeRoute(journey: JourneyFloors): NativeRoute {
  function project({ storey, points }: FloorLine) {
    const frame = frameOf(storey)
    return { level: storey, path: points.map(([x, z]) => frame.at(x, z)) }
  }
  return {
    lines: journey.stretches.map(project),
    thresholds: journey.thresholds.map(project),
    steps: journey.steps.map((step) =>
      step ? { ...project(step), arrival: step.arrival && project(step.arrival) } : null,
    ),
    start: journey.start && project(journey.start),
    end: journey.end && project(journey.end),
  }
}

const rgb = (hex: string) => parseInt(hex.slice(1), 16)
const colours = drawingColours
const tops = new Map(
  [...Object.values(colours.rooms), washroomColour, colours.staff].map((colour) => [rgb(colour), colour]),
)
const details = new Map(
  [
    colours.walkway,
    colours.staff,
    colours.stairs,
    colours.treads,
    colours.opening,
    colours.wallTop,
    colours.glassFrame,
    colours.label,
    colours.liftCar,
    colours.liftCarUnsure,
  ].map((colour) => [rgb(colour), colour]),
)

type Surface = { colour: string; height: number; edges: Map<number, number[]> }
function triangle(next: Surface['edges'], a: number, b: number, c: number) {
  if (a === b || b === c || c === a) return
  const side = (u: number, v: number) => {
    const reverse = next.get(v)
    const at = reverse?.indexOf(u) ?? -1
    if (reverse && at >= 0) reverse.splice(at, 1)
    else if (next.has(u)) next.get(u)!.push(v)
    else next.set(u, [v])
  }
  side(a, b)
  side(b, c)
  side(c, a)
}

function outline(next: Surface['edges'], point: (i: number) => XY, holes: boolean) {
  const rings: XY[][] = []
  for (const [start, out] of next) {
    while (out.length) {
      let v: number | undefined = start
      const ring: XY[] = []
      do {
        // Separate mesh corners can round to the same map coordinate.
        // Send that point once, including across the closing edge.
        const p = point(v)
        const last = ring.at(-1)
        if (!last || last[0] !== p[0] || last[1] !== p[1]) ring.push(p)
        v = next.get(v)?.pop()
      } while (v !== undefined && v !== start)
      const last = ring[ring.length - 1]
      if (last[0] === ring[0][0] && last[1] === ring[0][1]) ring.pop()
      if (v !== start || ring.length < 3) continue
      ring.push(ring[0])
      rings.push(ring)
    }
  }
  return polygons(rings, holes)
}

/** The signed visitor outline already has the main building's roof
 * terraces. Use their actual outlines and elevations, including courtyards. */
export function campusRoofs({ positions, indices, colors }: Outline): GeoJSON.Feature[] {
  const groups = new Map<string, Surface & { real: string; realDark: string }>()
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3,
      b = indices[i + 1] * 3,
      c = indices[i + 2] * 3
    const height = positions[a + 1]
    if (height <= 0 || positions[b + 1] !== height || positions[c + 1] !== height) continue
    // The model has its buildings in one piece, so each face says whose roof it is.
    const middle = (k: number) => (positions[a + k] + positions[b + k] + positions[c + k]) / 3
    const { light, dark } = roofMaterial(middle(0), middle(2))
    const id = height + light
    let group = groups.get(id)
    if (!group) {
      const colour = '#' + ((colors[a] << 16) + (colors[a + 1] << 8) + colors[a + 2]).toString(16).padStart(6, '0')
      group = { colour, height, edges: new Map(), real: light, realDark: dark }
      groups.set(id, group)
    }
    triangle(group.edges, a, b, c)
  }
  const frame = frameOf('1')
  return [...groups.values()].map(({ height, colour, edges, real, realDark }) => ({
    type: 'Feature',
    properties: { kind: 'roof', height, colour, dark: drawnColour(colour, true), real, realDark },
    geometry: {
      type: 'MultiPolygon',
      coordinates: outline(edges, (i) => frame.at(positions[i], positions[i + 2]), true),
    },
  }))
}

/** Trace shared edges once. The visitor has hundreds of thousands of mesh
 * triangles per floor. Send only the contours of horizontal surfaces and
 * the web viewer's reviewed room boundaries to MapLibre Native. */
function contours({ storey, positions, colours, indices, depth, common, plain, frame }: FloorScene, theatre: boolean) {
  // Secondary buildings have independent triangles without shared indices.
  const lookup = !isMainFloor(storey) ? new Map<number, number>() : undefined
  function vertex(index: number) {
    if (!lookup) return index
    const xy = key(positions[index], positions[index + 1])
    const shared = lookup.get(xy)
    if (shared !== undefined) return shared
    lookup.set(xy, index)
    return index
  }
  const groups = new Map<number, Surface>()
  const base = storeyElevation(storey)
  const teaching = rgb(drawingColours.rooms.teaching)
  const stairs = rgb(drawingColours.stairs)
  const main = isMainFloor(storey)
  const tints = new Map<number, string>()
  // Quantize projected metres to a centimetre for matching room vertices
  // in the double precision boundary and the single precision mesh.
  const key = (x: number, y: number) => Math.round(x * 4e9) * 1e6 + Math.round(y * 4e9)
  for (let i = depth ?? 0; i < (theatre ? indices.length : plain); i += 3) {
    if (theatre && i >= common && i < plain) continue
    const a = indices[i] * 3,
      b = indices[i + 1] * 3,
      c = indices[i + 2] * 3
    const tint = (colours[a] << 16) + (colours[a + 1] << 8) + colours[a + 2]
    // The Agora cutaway looks down into both Floor 1 theatres. Keep
    // their finish in plan without creating another selectable room.
    const auditorium = storey === '2' && tint === teaching && positions[a + 2] < base * frame.metre
    const room = !auditorium && tops.get(tint)
    if (room) {
      for (const v of [a, b, c]) tints.set(key(positions[v], positions[v + 1]), room)
      // Like a walkway, a staff corridor may cover an unnumbered floor finish.
      if (!details.has(tint)) continue
    }
    // Theatre risers and lower stair flights use vertex colours outside
    // the room palette. Leave the original surveyed tints intact.
    const alternative = i >= plain && tint !== rgb(drawingColours.wallTop)
    const lower = tint === 0xbcd7d0 || tint === 0x90b6ae
    if ((!details.has(tint) && !alternative && !lower && !auditorium) || a === b || b === c || c === a) continue
    // Side faces have no area in plan.
    if (positions[a + 2] !== positions[b + 2] || positions[a + 2] !== positions[c + 2]) continue
    const cross =
      (positions[b] - positions[a]) * (positions[c + 1] - positions[a + 1]) -
      (positions[c] - positions[a]) * (positions[b + 1] - positions[a + 1])
    // A threshold or stair may also have an underside. Draw each top once.
    if (
      cross >= 0 &&
      (main || tint === stairs) &&
      tint !== rgb(drawingColours.walkway) &&
      tint !== rgb(drawingColours.staff)
    )
      continue
    // Native extrusion heights are metres above the map. Distinguish
    // split levels, thresholds and individual risers instead of collapsing
    // every wall to a constant height. Lower flights remain visible in plan.
    const cm = Math.max(0, Math.round((positions[a + 2] / frame.metre - base) * 100))
    const key3d = cm * 0x1000000 + tint
    let group = groups.get(key3d)
    if (!group) {
      group = {
        colour: details.get(tint) ?? '#' + tint.toString(16).padStart(6, '0'),
        height: cm / 100,
        edges: new Map(),
      }
      groups.set(key3d, group)
    }
    triangle(group.edges, vertex(a), vertex(b), vertex(c))
  }
  return { groups, colourAt: (x: number, y: number) => tints.get(key(x, y)) }
}

// The outline of a walkway or wall can wrap around rooms, shafts or an open
// courtyard. An interior loop is a hole in the smallest containing face.
function polygons(rings: XY[][], keepHoles: boolean) {
  const outer: XY[][][] = []
  const holes: XY[][] = []
  for (const ring of rings) {
    let area = 0
    for (let i = 1; i < ring.length; i++)
      area += (ring[i][0] - ring[i - 1][0]) * (ring[i][1] + ring[i - 1][1] - 2 * ring[0][1])
    if (Math.abs(area) < 1e-14) continue
    if (keepHoles && area > 0) holes.push(ring)
    else outer.push([area > 0 ? ring.reverse() : ring])
  }
  if (holes.length) {
    const candidates = outer
      .map(([ring]) => {
        const xs = ring.map((p) => p[0]),
          ys = ring.map((p) => p[1])
        return { ring, size: (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) }
      })
      .sort((a, b) => a.size - b.size)
    const byRing = new Map(outer.map((polygon) => [polygon[0], polygon]))
    for (const hole of holes) {
      const owner = candidates.find(({ ring }) =>
        booleanPointInPolygon({ type: 'Point', coordinates: hole[0] }, { type: 'Polygon', coordinates: [ring] }),
      )
      if (owner) byRing.get(owner.ring)!.push(hole)
      else outer.push([hole.reverse()])
    }
  }
  return outer
}

export function nativeFloor(scene: FloorScene, theatre = false): NativeFloor {
  const { storey: level, rooms, frame, positions } = scene
  const features: GeoJSON.Feature[] = []
  const titles: NativeFloor['titles'] = {}
  const anchors: NativeFloor['anchors'] = {}
  const bounds: NativeFloor['bounds'] = [Infinity, Infinity, -Infinity, -Infinity]
  const at = ([x, y]: number[]): XY => {
    const [lng, lat] = lngLat([frame.origin[0] + x, frame.origin[1] + y])
    bounds[0] = Math.min(bounds[0], lng)
    bounds[1] = Math.min(bounds[1], lat)
    bounds[2] = Math.max(bounds[2], lng)
    bounds[3] = Math.max(bounds[3], lat)
    return [Math.round(lng * 1e7) / 1e7, Math.round(lat * 1e7) / 1e7]
  }
  const paint = (colour: string) => ({ colour, dark: drawnColour(colour, true) })
  const { groups, colourAt } = contours(scene, theatre)
  for (const { colour, height, edges: next } of [...groups.values()].sort((a, b) => a.height - b.height)) {
    const wall = colour === colours.wallTop || colour === colours.glassFrame
    const walkway = colour === colours.walkway
    const coordinates = outline(next, (i) => at([positions[i], positions[i + 1]]), wall || walkway)
    if (!coordinates.length) continue
    // Keep the full partitions within the native bridge budget. Walkway
    // edges have thousands of near-collinear points from the slab mesh, and
    // plain walls drawn through columns add a few along straight walls.
    // After assigning holes, thin the walkways within 1 cm and the rest
    // within 5 mm, which their rounded coordinates already allow.
    if (isMainFloor(level)) {
      const slack = walkway ? 0.01 : 0.005
      for (const polygon of coordinates) {
        for (const [i, ring] of polygon.entries()) {
          if (ring.length <= 5) continue
          const thin = simplifyPath(ring, slack)
          if (thin.length >= 4) polygon[i] = thin as XY[]
        }
      }
    }
    features.push({
      type: 'Feature',
      properties: { ...paint(colour), kind: wall ? 'wall' : colour === colours.label ? 'marking' : 'surface', height },
      geometry: { type: 'MultiPolygon', coordinates },
    })
  }
  const footprints: NativeFloor['footprints'] = {}
  const unlisted: NativeFloor['unlisted'] = {}
  const shared = new Map<string, string>()
  for (const [id, room] of rooms) {
    if (room.unlisted && room.anchor)
      unlisted[id] = { at: at(room.anchor), name: room.unlisted + ' · ' + storeyName(level) }
    const votes = new Map<string, number>()
    const coordinates = room.rings.map((ring) => {
      const points = ring.map(([x, y]) => {
        const colour = colourAt(x, y)
        if (colour) votes.set(colour, (votes.get(colour) ?? 0) + 1)
        return at([x, y])
      })
      points.push(points[0])
      return points
    })
    const key = JSON.stringify(coordinates)
    const footprint = shared.get(key) ?? id
    shared.set(key, footprint)
    footprints[id] = footprint
    const colour = room.locker
      ? colours.lockers
      : ([...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? colours.rooms.other)
    features.push({
      type: 'Feature',
      properties: {
        ...paint(colour),
        chosen: selectedRoomColour(colour),
        chosenDark: selectedRoomColour(drawnColour(colour, true)),
        kind: 'room',
        footprint,
        id,
        lockerRange: room.locker?.range,
        building: room.locker?.building,
        height: Math.max(0.015, Math.round((room.height / frame.metre - storeyElevation(level)) * 1000) / 1000),
      },
      geometry: { type: 'Polygon', coordinates },
    })
  }
  function label(point: number[], text: string, scale: number, id?: string, unsure?: boolean) {
    const coordinates = at(point)
    if (id) anchors[id] = coordinates
    if (!Number.isFinite(scale)) return
    features.push({
      type: 'Feature',
      properties: { kind: 'label', id, text, scale, unsure },
      geometry: { type: 'Point', coordinates },
    })
  }
  for (const item of scene.labels) {
    if (item.caption) {
      label(item.at, item.text, showsFrom[item.rank])
      continue
    }
    titles[item.id] = selectedRoomLabel(item.id, item)
    label(item.at, item.text, showsFrom[item.rank], item.id)
  }
  for (const lift of scene.lifts) label(lift.at, lift.name, LIFTS_FROM, undefined, lift.uncertain)
  if (!features.length || !bounds.every(Number.isFinite)) throw Error('The floor has no visible geometry.')
  return {
    level,
    bounds,
    anchors,
    titles,
    footprints,
    unlisted,
    source: JSON.stringify({ type: 'FeatureCollection', features }),
  }
}

/** A model number is not necessarily a routable door. */
export function numberedRoom(campus: Campus, level: Level, id: string) {
  if (!isMainFloor(level)) return
  return campus.directory.pick(id, level)
}
