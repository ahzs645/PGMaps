import { outdoorLevels, outdoorRuns } from '@/pages/dev-indoor-maps/outdoorVisibility'
import { withLowerFloors } from '@/pages/dev-indoor-maps/lowerFloors'
import { withRoomNames } from '@/pages/dev-indoor-maps/roomNames'
import type { Campus, Outline, Trip as VisitorTrip } from '@/pages/dev-indoor-maps/campus'
import { floorName } from '@/pages/dev-indoor-maps/campus'
import { reviewEntrances } from '@/pages/dev-indoor-maps/entrances'
import { joinProfiles, walkProfile, type GroundHeight } from '@/pages/dev-indoor-maps/campusGround'
import { fitCampus, original, pixel, shellHash, city } from '@/pages/dev-indoor-maps/alignment'
import {
  campusJourney,
  doorwayLines,
  indoors,
  sameFacility,
  type CampusMapData,
  type Journey,
  type Destination as CampusPlace,
} from '@/pages/dev-indoor-maps/campusJourney'
import { accessNote, destinations, facilityPlace, labDoor } from '@/pages/dev-indoor-maps/facilityRoutes'
import { sportGap, sportName, sportRoom, sportStop } from '@/pages/dev-indoor-maps/sportCentre'
import { tripGuide } from '@/pages/dev-indoor-maps/tripGuide'
import { createWalking, distanceText } from '@/pages/dev-indoor-maps/walking'
import { routeParams } from '@/pages/dev-indoor-maps/routeLink'
import trails from '@/pages/dev-indoor-maps/trails.json?raw'
import approaches from '@/pages/dev-indoor-maps/approaches.json?raw'
import paths from '@/pages/dev-indoor-maps/campus-paths.json?raw'
import pathEdits from '@/pages/dev-indoor-maps/path-edits.json?raw'
import roads from '@/pages/dev-indoor-maps/unbc-roads.geojson?raw'
import sport from '@/pages/dev-indoor-maps/unbc-187677.geojson?raw'
import lab from '@/pages/dev-indoor-maps/unbc-187629.geojson?raw'
import { stepLevel, type CampusData, type Destination, type RouteInput, type Trip, type XY } from './model'
import { campusRoofs } from './nativeFloor'

const fit = fitCampus(original)
export function located(place: CampusPlace): Destination {
  return indoors(place) ? { ...place, coordinate: fit.forward(pixel(...place.local)) } : place
}

export function loadCampus(campus: Campus): CampusMapData {
  if (campus.outlineHash !== shellHash) throw Error('Campus placement needs updating.')
  return {
    ...withRoomNames(withLowerFloors(campus)),
    network: createWalking(JSON.parse(trails), JSON.parse(paths), JSON.parse(approaches), JSON.parse(pathEdits)),
  }
}

function routeEntrances(campus: CampusMapData) {
  const entrances: CampusData['entrances'] = []
  let entranceError: string | undefined
  let rows: ReturnType<typeof reviewEntrances> = []
  try {
    rows = reviewEntrances(campus, fit)
    for (const { building, room, floor, gap, review, levelAgrees } of rows) {
      const caution = levelAgrees === false ? ' The ground and floor heights differ.' : ''
      entrances.push({
        room,
        building,
        note: floorName(floor) + ' · ' + distanceText(gap) + ' gap. ' + review + caution,
      })
    }
  } catch (error) {
    // A revised trail graph can invalidate the door checks without affecting indoor search or drawings.
    entranceError = error instanceof Error ? error.message : 'Could not review the main entrances.'
  }
  entrances.push({
    room: sportRoom,
    building: sportName,
    note: distanceText(sportGap) + ' approach. ' + accessNote('14'),
  })
  return { entrances, entranceError, rows }
}

export function campusData(campus: CampusMapData, drawing: Outline): CampusData {
  const { network, directory } = campus
  const { rows, ...review } = routeEntrances(campus)
  const levels = outdoorLevels(network)
  const bus = network.anchor('P01')
  const book = located(directory.pick('07-240', '1')!)
  const track = facilityPlace(network, '14-304')!
  const lobby = facilityPlace(network, '11-121')!
  const west = located(directory.pick('10-1000', '1')!)
  const east = located(directory.pick('10-2000', '2')!)
  return {
    count: directory.count + destinations.length,
    ...review,
    profiles: [...campus.profiles],
    suggestions: [book, bus, west, east, track, lobby],
    facilities: destinations.map((p) => facilityPlace(network, p.id)!),
    examples: [
      [west, east],
      [bus, book],
      [book, track],
      [located(campus.example[0]), located(campus.example[1])],
    ],
    buildings: [
      ...drawing.labels.map(([id, x, , z]) => ({
        ...campus.manifest.buildings?.find((b) => b.id === id),
        id,
        at: fit.forward(pixel(x / 1000, z / 1000)),
      })),
      { id: '14', at: sportStop.coordinate },
      { id: '11', at: labDoor },
      { id: 'P01', at: bus.coordinate },
    ],
    paths: {
      type: 'FeatureCollection',
      features: [
        ...JSON.parse(roads).features,
        ...[city, JSON.parse(sport), JSON.parse(lab)].map((feature, i) => ({
          ...feature,
          properties: { kind: 'building', height: i ? feature.properties.BuildingHeight : undefined },
        })),
        ...campusRoofs(drawing),
        ...doorwayLines(rows, network).features,
        ...outdoorRuns(network, levels).map(({ coordinates, level }) => ({
          type: 'Feature',
          properties: { kind: 'walk', level },
          geometry: { type: 'LineString', coordinates },
        })),
        ...network.walks.edges.map((edge) => ({
          type: 'Feature',
          properties: { edge: edge.id, kind: 'walk-target', level: levels.get(edge.id) },
          geometry: {
            type: 'LineString',
            coordinates: network.curves.get(edge.id) ?? [network.point(edge.from), network.point(edge.to)],
          },
        })),
      ],
    },
  }
}

export function solve(
  campus: CampusMapData,
  view: Parameters<typeof campusJourney>[0]['view'],
  input: RouteInput,
  signal: AbortSignal,
) {
  const { from, to } = input
  const outside = !sameFacility(from, to) && (input.outside || !indoors(from) || !indoors(to))
  return campusJourney({ ...input, campus, view, outside, excludedEntrances: new Set(input.excluded) }, signal)
}

// Keep worker handles and step callbacks inside the renderer.
export function itinerary(
  route: Journey & Partial<Pick<VisitorTrip, 'line'>>,
  input: RouteInput,
  ground?: GroundHeight,
): Trip {
  // A visitor-only trip has local metres. Facility floors have independent
  // origins, so mark only their campus entrance on the outdoor map.
  const extent: XY[] = route.overview?.extent ??
    route.line?.map(([x, z]) => fit.forward(pixel(x, z))) ?? [input.from.coordinate, input.to.coordinate]
  // Profiles omit the unsurveyed links between the paths and the indoor graph.
  const walks = route.overview?.walks.filter((walk) => walk.length > 1)
  return {
    warnings: route.warnings,
    distance: distanceText(route.metres),
    steps: route.steps.map((step) => ({ message: step.message, level: stepLevel(step), facility: step.facility })),
    guide: tripGuide(route.steps),
    overview: route.overview,
    slope: ground && walks?.length ? joinProfiles(walks.map((walk) => walkProfile(walk, ground))) : undefined,
    extent,
    link: '?' + routeParams('', { ...input, via: input.outside, excluded: new Set(input.excluded) }).toString(),
  }
}
