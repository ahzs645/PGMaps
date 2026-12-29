/**
 * What the maps of a campus plan show besides the campus itself: uses, routes, open space, and what UNBC's Campus
 * Master Plan proposes. Kept as GeoJSON (`campus-plan.json`), so any map program can read it. No DOM.
 */
type LngLat = [number, number]
export type PlanShape = 'point' | 'line' | 'area'
/** Whether it was there when the plan was made, or is only proposed. */
export type PlanStatus = 'existing' | 'proposed'

/** A kind drawn as either has a list; the editor starts with the first. */
const kinds = {
  // Getting around
  'indoor-path': ['Indoor walking path', 'line', 'Walking and cycling'],
  'outdoor-path': ['Outdoor walking path', 'line', 'Walking and cycling'],
  'connector-trail': ['Connector trail', 'line', 'Walking and cycling'],
  'regional-trail': ['Regional trail', 'line', 'Walking and cycling'],
  'regional-trail-paved': ['Paved regional trail', 'line', 'Walking and cycling'],
  'trail-link': ['Trail connection', 'line', 'Walking and cycling'],
  'multi-use-path': ['Multi-use path', 'line', 'Walking and cycling'],
  'cycle-lane': ['Cycle lanes', 'line', 'Walking and cycling'],
  'cycle-sharrow': ['Shared lane for cycling', 'line', 'Walking and cycling'],
  entrance: ['Main entrance', 'point', 'Walking and cycling'],
  'crossing-area': ['Pedestrian crossing', ['point', 'area'], 'Walking and cycling'],
  crossing: ['Crosswalk', 'line', 'Walking and cycling'],
  shower: ['Showers', 'point', 'Walking and cycling'],
  'bike-storage': ['Bike storage', 'point', 'Walking and cycling'],
  'bike-stand': ['Bike repair stand', 'point', 'Walking and cycling'],
  // Roads
  'ring-road': ['Ring Road', ['line', 'area'], 'Roads and transit'],
  roadway: ['Road', ['line', 'area'], 'Roads and transit'],
  'drop-off': ['Drop-off', ['line', 'area'], 'Roads and transit'],
  service: ['Servicing and loading', ['line', 'area'], 'Roads and transit'],
  'parking-lot': ['Parking lot', 'area', 'Roads and transit'],
  'bus-route': ['Bus route', 'line', 'Roads and transit'],
  'bus-stop': ['Bus stop', 'point', 'Roads and transit'],
  // Open space
  garden: ['Botanical garden', 'area', 'Open space'],
  meadow: ['Meadow', 'area', 'Open space'],
  lawn: ['Lawn', 'area', 'Open space'],
  'edge-landscape': ['Edge landscape', 'area', 'Open space'],
  'green-roof': ['Green roof', 'area', 'Open space'],
  plaza: ['Plaza', 'area', 'Open space'],
  courtyard: ['Courtyard', 'area', 'Open space'],
  'pedestrian-zone': ['Drop-off with walking first', 'area', 'Open space'],
  forest: ['Forest', 'area', 'Open space'],
  pond: ['Pond', 'area', 'Open space'],
  stream: ['Stream', 'line', 'Open space'],
  grove: ['Tree grove', 'area', 'Open space'],
  deck: ['Deck', 'area', 'Open space'],
  seating: ['Outdoor seating', 'area', 'Open space'],
  stairs: ['Outdoor stairs', 'area', 'Open space'],
  tree: ['Tree', 'point', 'Open space'],
  // Planning
  building: ['New building', 'area', 'Planning'],
  'building-expansion': ['Building expansion', 'area', 'Planning'],
  axis: ['Campus axis', 'line', 'Planning'],
  view: ['View', 'line', 'Planning'],
  district: ['Campus district', 'area', 'Planning'],
  'landscape-area': ['Landscape area', 'point', 'Planning'],
  note: ['Note', 'point', 'Planning'],
  'amenity-area': ['Amenity area', 'point', 'Planning'],
  gateway: ['Gateway', 'point', 'Planning'],
  connection: ['Better way to open space', 'point', 'Planning'],
  'land-trust': ['Future land trust', 'area', 'Planning'],
  heat: ['Heating loop', 'line', 'Planning'],
  // Beyond the campus
  land: ['Land', 'area', 'Region'],
  region: ['UNBC region', 'area', 'Region'],
  town: ['Town', 'point', 'Region'],
} as const satisfies Record<string, readonly [string, PlanShape | readonly PlanShape[], string]>
export type PlanKind = keyof typeof kinds
export const planKinds = Object.fromEntries(
  Object.entries(kinds).map(([id, [label, shapes, group]]) => [id, { label, shapes: [shapes].flat(), group }]),
) as Record<PlanKind, { label: string; shapes: PlanShape[]; group: string }>
const has = (all: object, key: string) => Object.keys(all).includes(key)
export const isPlanKind = (value: unknown): value is PlanKind => typeof value === 'string' && has(planKinds, value)

export interface PlanFeature {
  id: string
  kind: PlanKind
  status: PlanStatus
  /** The maps it is on, when not on every map that shows its kind. */
  maps?: string[]
  name?: string
  /** A number or letter it goes by: a bus route, a place in a legend. */
  ref?: string
  /** What sets it apart from others of its kind: `core` land, a `low`-temperature loop. */
  sort?: string
  text?: string
  /** Metres, of a place drawn as a circle. */
  radius?: number
  /** Degrees clockwise from north. */
  bearing?: number
  /** Where a line has arrows. */
  arrows?: 'start' | 'end' | 'both'
  shape: { point: LngLat } | { line: LngLat[] } | { area: LngLat[][] }
}
export const shapeOf = ({ shape }: Pick<PlanFeature, 'shape'>): PlanShape =>
  'point' in shape ? 'point' : 'line' in shape ? 'line' : 'area'
/** Every point of it. */
export const pointsOf = ({ shape }: Pick<PlanFeature, 'shape'>): LngLat[] =>
  'point' in shape ? [shape.point] : 'line' in shape ? shape.line : shape.area.flat()

/** What each building is for and how it is heated. */
export const buildingUses = {
  'student-life': 'Student life and services',
  administration: 'Administration',
  academic: 'Academic',
  residence: 'Residences',
  operations: 'Operations',
} as const
export const buildingHeats = {
  core: 'Core campus hot water loop',
  low: 'Low-temperature district heating loop',
  none: 'Not on a heating loop',
} as const
export interface BuildingFacts {
  use?: keyof typeof buildingUses
  heat?: keyof typeof buildingHeats
}
/** Buildings by the ids of `campus-site.json`. */
export type BuildingBook = Record<string, BuildingFacts>
export interface CampusPlan {
  features: PlanFeature[]
  buildings: BuildingBook
}

const texts = ['name', 'ref', 'sort', 'text'] as const
const isPlace = (value: unknown): value is LngLat =>
  Array.isArray(value) &&
  value.length === 2 &&
  value.every(Number.isFinite) &&
  Math.abs(value[0] as number) <= 180 &&
  Math.abs(value[1] as number) <= 90
const isRing = (value: unknown): value is LngLat[] =>
  Array.isArray(value) &&
  value.length > 3 &&
  value.every(isPlace) &&
  value[0][0] === value.at(-1)![0] &&
  value[0][1] === value.at(-1)![1]

function shapeIn(geometry: { type?: unknown; coordinates?: unknown } | null): PlanFeature['shape'] | undefined {
  const at = geometry?.coordinates
  if (geometry?.type === 'Point' && isPlace(at)) return { point: at }
  if (geometry?.type === 'LineString' && Array.isArray(at) && at.length > 1 && at.every(isPlace)) return { line: at }
  if (geometry?.type === 'Polygon' && Array.isArray(at) && at.length && at.every(isRing)) return { area: at }
}

/** The features of a file that are in order, and what is wrong with the others. */
export function checkPlan(value: unknown): CampusPlan & { faults: string[] } {
  const file = value as { type?: unknown; features?: unknown; buildings?: unknown }
  if (file?.type !== 'FeatureCollection' || !Array.isArray(file.features))
    return { features: [], buildings: {}, faults: ['This is not a GeoJSON file.'] }
  const features: PlanFeature[] = []
  const faults: string[] = []
  const seen = new Set<string>()
  file.features.forEach((raw, i) => {
    const { id, properties, geometry } = (raw ?? {}) as Record<string, never>
    const p = (properties ?? {}) as Record<string, unknown>
    const fault = (what: string) => void faults.push((typeof id === 'string' ? id : 'Number ' + (i + 1)) + ': ' + what)
    if (typeof id !== 'string' || !/^[a-z0-9-]+$/.test(id)) return fault('it has no id.')
    if (seen.has(id)) return fault('another one has this id.')
    if (!isPlanKind(p.kind)) return fault('its kind is not known.')
    if (p.status !== 'existing' && p.status !== 'proposed') return fault('it does not say if it exists or is proposed.')
    const shape = shapeIn(geometry)
    if (!shape || !planKinds[p.kind].shapes.includes(shapeOf({ shape })))
      return fault(
        'it should be drawn as ' +
          planKinds[p.kind].shapes.map((s) => ({ point: 'a point', line: 'a line', area: 'an area' })[s]).join(' or ') +
          '.',
      )
    if (texts.some((key) => p[key] !== undefined && typeof p[key] !== 'string'))
      return fault('one of its texts is not text.')
    if ((['radius', 'bearing'] as const).some((key) => p[key] !== undefined && !Number.isFinite(p[key])))
      return fault('its size or direction is not a number.')
    if (p.arrows !== undefined && !['start', 'end', 'both'].includes(p.arrows as string))
      return fault('its arrows are not known.')
    if (p.maps !== undefined && !(Array.isArray(p.maps) && p.maps.every((m) => typeof m === 'string')))
      return fault('its maps are not a list.')
    seen.add(id)
    const { kind, status, maps, name, ref, sort, text, radius, bearing, arrows } = p as unknown as PlanFeature
    features.push(
      JSON.parse(JSON.stringify({ id, kind, status, maps, name, ref, sort, text, radius, bearing, arrows, shape })),
    )
  })
  const buildings: BuildingBook = {}
  for (const [id, facts] of Object.entries((file.buildings ?? {}) as Record<string, BuildingFacts>)) {
    const { use, heat } = facts ?? {}
    if ((use && !has(buildingUses, use)) || (heat && !has(buildingHeats, heat)))
      faults.push('Building ' + id + ': its use or heating is not known.')
    else buildings[id] = { ...(use && { use }), ...(heat && { heat }) }
  }
  return { features, buildings, faults }
}
export function readCampusPlan(value: unknown): CampusPlan {
  const { features, buildings, faults } = checkPlan(value)
  if (faults.length) throw Error('The plan layers could not be read. ' + faults[0])
  return { features, buildings }
}

/** To a tenth of a metre. */
const six = (value: number) => Math.round(value * 1e6) / 1e6
const rounded = (places: readonly LngLat[]) => places.map(([x, y]): LngLat => [six(x), six(y)])
/** The file's text, one feature a line. */
export function formatPlan({ features, buildings }: CampusPlan) {
  const line = ({ id, shape, ...properties }: PlanFeature) =>
    JSON.stringify({
      type: 'Feature',
      id,
      properties,
      geometry:
        'point' in shape
          ? { type: 'Point', coordinates: rounded([shape.point])[0] }
          : 'line' in shape
            ? { type: 'LineString', coordinates: rounded(shape.line) }
            : { type: 'Polygon', coordinates: shape.area.map(rounded) },
    })
  return (
    '{"type":"FeatureCollection",\n"buildings":' +
    JSON.stringify(buildings) +
    ',\n"features":[\n' +
    features.map(line).join(',\n') +
    '\n]}\n'
  )
}
