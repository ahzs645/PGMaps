import terrain from './trail-terrain.json'
import insidePolygon from '@turf/boolean-point-in-polygon'
import nearestPoint from '@turf/nearest-point-on-line'
import { groundDistance, type FittedTransformation } from '../dev-georeference/transforms'
import { city, cityLines, pixel, shellHash } from './alignment'
import type { Campus, Floor } from './campus'
import type { Walking, Stop } from './walking'
import proposal from './entrances.json'

export const maxEntranceGap = 15
export type Entrance = ReturnType<typeof reviewEntrances>[number]
export function reviewEntrances(
  campus: Pick<Campus, 'manifest' | 'outlineHash' | 'directory'> & { network: Walking },
  fit: FittedTransformation,
) {
  const { manifest, network, directory } = campus
  const { walks, busLoopEntry, nameOf } = network
  if (
    manifest?.schemaVersion !== 1 ||
    manifest.id !== 'unbc' ||
    manifest.revision !== proposal.graph ||
    proposal.trails !== walks.sourceSha256 ||
    manifest.outline !== proposal.outline ||
    campus.outlineHash !== shellHash ||
    proposal.outline !== shellHash
  )
    throw Error('The visitor or trail data changed. Review the proposed entrances first.')
  return proposal.candidates.map((candidate) => {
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
    const gap = groundDistance(tip, stop.coordinate)
    // This concerns the drawn trail endpoint only. A footprint gives no
    // passage, door or elevation information, including under an overhang.
    const point: GeoJSON.Point = { type: 'Point', coordinates: stop.coordinate }
    const offset = nearestPoint(cityLines.features[0], point, { units: 'meters' }).properties.dist
    const footprint = offset < 0.05 ? 'on' : insidePolygon(point, city) ? 'inside' : 'outside'
    const location =
      footprint === 'on' ? 'on the City outline' : offset.toFixed(1) + ' m ' + footprint + ' the City outline'
    const terrainM =
      walks.sourceSha256 === terrain.trails ? terrain.ground[target as keyof typeof terrain.ground] : undefined
    return { ...candidate, terrainM, floor, door, stop, tip, gap, footprint, location }
  })
}

export function entranceSurvey(entries: Entrance[]) {
  return {
    type: 'FeatureCollection',
    name: 'UNBC provisional entrance links for field review',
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
      geometry: { type: 'LineString', coordinates: [e.tip, e.stop.coordinate] },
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
        status: 'Provisional, unverified',
        review: e.review,
        door_lat: null,
        door_lon: null,
        elevation_datum: '',
        terrain_cgvd2013_m: e.terrainM ?? null,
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
