import terrain from './trail-terrain.json'
import insidePolygon from '@turf/boolean-point-in-polygon'
import nearestPoint from '@turf/nearest-point-on-line'
import { groundDistance, type FittedTransformation } from '../dev-georeference/transforms'
import { city, cityLines, pixel, shellHash } from './alignment'
import type { Campus, Floor } from './campus'
import type { Walking, Stop, XY } from './walking'
import proposal from './entrances.json'
import ground from './campus-ground.json'
import { FLOOR_AGREES, floorOffset } from './campusGround'

type Candidate = (typeof proposal.candidates)[number] & { via?: XY[] }
export type ApproachPacket = Omit<typeof proposal, 'candidates'> & {
  candidates: Candidate[]
  rooms: string[]
  distances: Record<string, number[]>
}

export function minimumHallway(network: Walking, place: string, room: string) {
  const data = network.approaches
  return data?.distances[place]?.[data.rooms.indexOf(room)] ?? 0
}

export function entranceCandidates(network: Walking): Candidate[] {
  return network.approaches ? [...proposal.candidates, ...network.approaches.candidates] : proposal.candidates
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
  return entranceCandidates(network).map((candidate) => {
    const { room, trail, target, x, z } = candidate
    const floor = candidate.floor as Floor
    const door = directory.pick(room, floor)
    const node = walks.nodes[target]
    const stop: Stop = node
      ? { id: target, node: target, coordinate: node.coordinate, name: nameOf(trail) }
      : { ...busLoopEntry, name: 'Bus loop at south wall' }
    if (
      !door ||
      door.floor !== floor ||
      (node
        ? !walks.edges.some((e) => e.sourceRoute === trail && (e.from === target || e.to === target))
        : busLoopEntry.split?.edge.id !== target || busLoopEntry.split.edge.sourceRoute !== trail)
    )
      throw Error('Recheck the indoor and outdoor endpoints at ' + room + '.')
    const tip = fit.forward(pixel(x, z))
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
    const outside = ground.trails === proposal.trails ? ground.doors.find((d) => d.room === room) : undefined
    const floorM = outside && ground.floor1 + outside.height
    const aboveFloor = outside && floorOffset(outside, ground.floor1)
    const levelAgrees = aboveFloor === undefined ? undefined : Math.abs(aboveFloor) <= FLOOR_AGREES
    return {
      ...candidate,
      approach,
      terrainM,
      floorM,
      aboveFloor,
      levelAgrees,
      floor,
      door,
      stop,
      tip,
      gap,
      footprint,
      location,
    }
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
