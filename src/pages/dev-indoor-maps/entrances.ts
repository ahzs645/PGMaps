import terrain from './trail-terrain.json'
import insidePolygon from '@turf/boolean-point-in-polygon'
import nearestPoint from '@turf/nearest-point-on-line'
import { groundDistance, type FittedTransformation } from '../dev-georeference/transforms'
import { city, cityLines, pixel, shellHash } from './alignment'
import type { Campus, Floor } from './campus'
import type { Walking, Stop } from './walking'
import proposal from './entrances.json'
import ground from './campus-ground.json'
import { FLOOR_AGREES, floorOffset } from './campusGround'
import { storeyElevation, type FloorLine } from './mapFloors'
import type { XY } from './walking'

type Reviewed = (typeof proposal.candidates)[number]
export type Candidate = Omit<Reviewed, 'via' | 'sill' | 'indoorDoor'> & {
  via?: number[][]
  sill?: number
  indoorDoor: number | null
  indoorRoom?: string
  localKeys?: string[]
  descent?: { stairs: [number, number, number][]; hall: XY[] }
  /** The path editor joined it to this path, or added it. */
  linked?: 'moved' | 'added'
}

/** From the graph stop to the outer sill, at the measured height of the doorway. */
export function entranceThreshold({ x, z, floor, height, via, sill }: Candidate): FloorLine | undefined {
  if (!via || !sill) return undefined
  const storey = floor as Floor
  const rise = ground.floor1 + height + 0.1 - storeyElevation(storey)
  return { storey, points: [[x, z], ...via.slice(0, sill)].map(([a, b]) => [a, b, rise]) }
}

// 07-276 has an upper sill and a lower visitor stop. Follow both flights
// on the cutaway, then join the public graph at the foot of 07-S201.
export function entranceDescent({ x, z, height, descent }: Candidate) {
  if (!descent) return []
  type Point = [number, number, number]
  const stairs: Point[] = [[x, z, height], ...descent.stairs]
  const hall: Point[] = [stairs.at(-1)!, ...descent.hall.map(([a, b]): Point => [a, b, 0])]
  function section(storey: Floor, path: Point[], down: string, up: string) {
    const line: FloorLine = {
      storey,
      points: path.map(([a, b, h]) => [a, b, ground.floor1 + h + 0.1 - storeyElevation(storey)]),
    }
    const metres = path
      .slice(1)
      .reduce((sum, [a, b, h], i) => sum + Math.hypot(a - path[i][0], b - path[i][1], h - path[i][2]), 0)
    return { line, metres, down, up }
  }
  return [
    section(
      '2',
      stairs,
      'Take the stairs down to the upper lounge, then follow 07-S201 to Floor 1',
      'Take stair 07-S201 up, then climb the next flight to upper entry 07-276',
    ),
    section(
      '1',
      hall,
      'Continue into Canfor Winter Garden 07-216',
      'Cross Canfor Winter Garden 07-216 to stair 07-S201',
    ),
  ]
}
export type ApproachPacket = Omit<typeof proposal, 'candidates'> & {
  candidates: Candidate[]
  rooms: string[]
  distances: Record<string, number[]>
}

export function minimumHallway(network: Walking, place: string, room: string) {
  const data = network.approaches
  return data?.distances[place]?.[data.rooms.indexOf(room)] ?? 0
}

/** The reviewed doors that directions use. */
export const reviewedDoors = (approaches: Pick<ApproachPacket, 'candidates'>): Candidate[] =>
  // Keep all four original survey controls in the source comparison. The
  // working graph needs a real exterior sill. 07-211 is inside, below L18.
  [...(proposal.candidates as Candidate[]).filter((row) => row.sill), ...approaches.candidates]

/** The doors as the path editor left them. One whose path is gone or closed leads nowhere. */
function linkDoors(rows: Candidate[], { walks, doors = {} }: Walking): Candidate[] {
  const links = Object.entries(doors)
  if (!links.length) return rows
  const trailAt = (node: string) =>
    walks.edges.find((e) => e.sourceRoute && (e.from === node || e.to === node))?.sourceRoute
  const known = new Set(rows.map((row) => row.room))
  const kept = rows.flatMap((row): Candidate[] => {
    const link = doors[row.room]
    if (link === undefined) return [row]
    const trail = link && trailAt(link.to)
    return trail ? [{ ...row, trail, target: link.to, via: row.via?.slice(0, row.sill), linked: 'moved' }] : []
  })
  const added = links.flatMap(([room, link]): Candidate[] => {
    if (known.has(room) || !link?.floor || !link.at || !link.door) return []
    const { to: target, floor, at, door } = link
    const trail = trailAt(target)
    if (!trail) return []
    return [
      {
        room,
        floor,
        trail,
        target,
        building: '',
        review: 'Joined to the path in the path editor. Check the door, its steps and its hours on site.',
        level: floor,
        height: Number((storeyElevation(floor) - ground.floor1).toFixed(2)),
        x: at[0],
        z: at[1],
        role: 'Added in the path editor',
        indoorDoor: null,
        via: [door],
        sill: 1,
        linked: 'added',
      },
    ]
  })
  return [...kept, ...added]
}
const candidates = new WeakMap<Walking, Candidate[]>()
export function entranceCandidates(network: Walking): Candidate[] {
  if (!network.approaches) return proposal.candidates as Candidate[]
  let rows = candidates.get(network)
  if (!rows) candidates.set(network, (rows = linkDoors(reviewedDoors(network.approaches), network)))
  return rows
}

export const maxEntranceGap = 15
export type Entrance = ReturnType<typeof reviewEntrances>[number]
export function reviewEntrances(
  campus: Pick<Campus, 'manifest' | 'outlineHash' | 'directory'> & { network: Walking },
  fit: FittedTransformation,
) {
  const { manifest, network, directory } = campus
  const { walks, busLoopEntry, nameOf, approaches } = network
  if (
    manifest?.schemaVersion !== 1 ||
    manifest.id !== 'unbc' ||
    manifest.revision !== proposal.graph ||
    proposal.trails !== walks.sourceSha256 ||
    manifest.outline !== proposal.outline ||
    campus.outlineHash !== shellHash ||
    proposal.outline !== shellHash ||
    (approaches &&
      (approaches.graph !== proposal.graph ||
        approaches.trails !== proposal.trails ||
        approaches.outline !== proposal.outline))
  )
    throw Error('The visitor or trail data changed. Review the entrances first.')
  return entranceCandidates(network).flatMap((candidate) => {
    const { room, trail, target, x, z } = candidate
    const floor = candidate.floor as Floor
    const stopFloor = candidate.descent ? '1' : floor
    const door = directory.pick(candidate.indoorRoom ?? room, stopFloor)
    // A room that a later indoor map renamed takes only its own door out.
    if (candidate.linked === 'added' && !door) return []
    const node = walks.nodes[target]
    const stop: Stop = node
      ? { id: target, node: target, coordinate: node.coordinate, name: nameOf(trail) }
      : { ...busLoopEntry, name: 'Bus loop at south wall' }
    if (
      !door ||
      door.floor !== stopFloor ||
      (node
        ? !walks.edges.some((e) => e.sourceRoute === trail && (e.from === target || e.to === target))
        : busLoopEntry.split?.edge.id !== target || busLoopEntry.split.edge.sourceRoute !== trail)
    )
      throw Error('Recheck the indoor and outdoor endpoints at ' + room + '.')
    const tip = fit.forward(pixel(x, z))
    const transfer = entranceDescent(candidate)
    const stairLine = transfer.flatMap(({ line }, i) =>
      line.points.slice(i ? 1 : 0).map(([a, b]) => fit.forward(pixel(a, b))),
    )
    const approach = [tip, ...(candidate.via ?? []).map(([x, z]) => fit.forward(pixel(x, z))), stop.coordinate]
    const gap = approach.slice(1).reduce((sum, next, i) => sum + groundDistance(approach[i], next), 0)
    // This concerns the drawn trail endpoint only. A footprint gives no
    // passage, door or elevation information, including under an overhang.
    const point: GeoJSON.Point = { type: 'Point', coordinates: stop.coordinate }
    const offset = nearestPoint(cityLines.features[0], point, { units: 'meters' }).properties.dist
    const footprint = offset < 0.05 ? 'on' : insidePolygon(point, city) ? 'inside' : 'outside'
    const location =
      footprint === 'on' ? 'on the City outline' : offset.toFixed(1) + ' m ' + footprint + ' the City outline'
    const terrainM =
      walks.sourceSha256 === terrain.trails ? terrain.ground[target as keyof typeof terrain.ground] : undefined
    // Floor 1's own height comes from the doors that agree (prepare-ground.py), so one that does not
    // shows a storey, a stair or the wrong door between the path and the room.
    const outside =
      ground.trails === proposal.trails && !candidate.linked ? ground.doors.find((d) => d.room === room) : undefined
    const floorM = outside && ground.floor1 + outside.height
    const aboveFloor = outside && floorOffset(outside, ground.floor1)
    const levelAgrees = aboveFloor === undefined ? undefined : Math.abs(aboveFloor) <= FLOOR_AGREES
    const row = {
      ...candidate,
      building: candidate.building || door.building || door.name,
      approach,
      terrainM,
      floorM,
      aboveFloor,
      levelAgrees,
      floor,
      door,
      stop,
      tip,
      hallTip: stairLine.at(-1) ?? tip,
      stairLine,
      transfer,
      stairMetres: transfer.reduce((total, section) => total + section.metres, 0),
      gap,
      footprint,
      location,
    }
    return [row]
  })
}

export function entranceSurvey(entries: Entrance[]) {
  return {
    type: 'FeatureCollection',
    name: 'UNBC entrance links for field review',
    description:
      'Each line runs from an estimated hallway stop to a trail point. Locate the actual exterior door separately. Model heights use a local zero. LiDAR estimates may interpolate under cover. Measure both path and sill independently.',
    attribution:
      'LidarBC 2024 (Open Government Licence – British Columbia), UNBC Trail Map, OpenIndoorMaps visitor drawing and City of Prince George Building Outlines 187676. Contains information licensed under the Open Government Licence – City of Prince George.',
    graph: proposal.graph,
    outline: proposal.outline,
    trails: proposal.trails,
    features: entries.map((e) => ({
      type: 'Feature',
      id: e.room,
      geometry: { type: 'LineString', coordinates: e.approach },
      properties: {
        room: e.room,
        building: e.building,
        indoor_floor: e.floor,
        model_level: e.level,
        model_height_m: e.height,
        indoor_stop: e.role,
        indoor_door: e.indoorDoor,
        trail: e.trail,
        target: e.target,
        trail_position: e.location,
        gap_m: Number(e.gap.toFixed(1)),
        status: e.via ? 'Estimated approach, not surveyed' : 'Accepted as placed, not surveyed',
        review: e.review,
        door_lat: null,
        door_lon: null,
        elevation_datum: '',
        terrain_cgvd2013_m: e.terrainM ?? null,
        floor_estimate_cgvd2013_m: e.floorM ?? null,
        ground_above_floor_m: e.aboveFloor === undefined ? null : Number(e.aboveFloor.toFixed(1)),
        door_elev_m: null,
        path_elev_m: null,
        grade_pct: null,
        clear_width_mm: null,
        sill_mm: null,
        steps: null,
        opener: 'Unknown',
        public_access: 'Unknown',
        hours: '',
        step_free: 'Unknown',
        surveyed_on: '',
        field_notes: '',
      },
    })),
  }
}
