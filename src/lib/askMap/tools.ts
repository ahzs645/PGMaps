import { distanceKm, geometryBounds, greatCircleArc } from '@pgmaps/geo-toolkit/calculations/geo'
import { nearestOnLine } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { formatNumber } from '@pgmaps/geo-toolkit/format'
import { simplifyToBudget } from '@/lib/routeTools/edit'
import { PLACE_CATEGORIES } from './intent'
import { regionById } from './regions'
import { boxAround, insidePoint } from './shapes'
import {
  AskError,
  countParks,
  driveRoute,
  findCentre,
  findNearby,
  findParks,
  findPlace,
  LAYERS,
  loadLayer,
  SOURCES,
  type LayerItem,
  type NearbyPlace,
  type Park,
  type SourceOptions,
} from './sources'
import type {
  Annotation,
  AskMemory,
  AskReply,
  Box,
  LayerId,
  ParksPlan,
  Place,
  Plan,
  Position,
  ReplyBlock,
  ReplyPart,
  ReplySource,
  ReplyStep,
  Route,
} from './types'

export interface ToolContext extends SourceOptions {
  memory: AskMemory
  /** What the map shows. */
  view: { center: Position; bounds: Box }
  onStep: (step: ReplyStep) => void
  /** A cached reader, so the layer on the map and the answer share one download. */
  readLayer?: (layer: LayerId) => Promise<LayerItem[]>
}

/** One colour for a whole set ("the parks in Utah"); the rest tell a few picks apart. */
export const ANNOTATION_COLOURS = ['#f5a524', '#3b82f6', '#ec4899', '#14b8a6', '#a855f7', '#84cc16'] as const
const [AMBER, BLUE, , TEAL, PURPLE] = ANNOTATION_COLOURS
const colourOf = (index: number) => ANNOTATION_COLOURS[index % ANNOTATION_COLOURS.length]
/** A to Z, then AA, AB… */
export const letterOf = (index: number): string =>
  (index >= 26 ? letterOf(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + (index % 26))

const MILE = 1609.344
/** How far from the line something still counts as along the way. */
const PARK_REACH_M = 3000
const ROAD_REACH_M = 1000
const FIRE_REACH_M = 20_000
/** Around a town rather than along a drive. */
const NEAR_ROAD_M = 50_000
const NEAR_FIRE_M = 100_000
/** Picks an answer names from a longer list. */
const PICKS = 6
/** Of a region's parks, more than this and the reply names the largest. */
const REGION_PICKS = 12
const PLACE_PICKS = 5

type Units = 'km' | 'mi'
const unitsOf = (...places: Place[]): Units => (places.every(({ country }) => country === 'us') ? 'mi' : 'km')
const distance = (metres: number, units: Units) => {
  if (units === 'km' && metres < 950) return `${Math.round(metres / 10) * 10} m`
  if (units === 'mi' && metres < 150) return `${Math.round(metres / 0.3048 / 10) * 10} ft`
  const value = metres / (units === 'mi' ? MILE : 1000)
  return `${formatNumber(value, { maximumFractionDigits: value < 100 ? 1 : 0 })} ${units}`
}
/** How far a search reached, as a round figure. */
const reachText = (metres: number, units: Units) => `${Math.round(metres / (units === 'mi' ? MILE : 1000))} ${units}`
function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  const [h, m] = [Math.floor(minutes / 60), minutes % 60]
  return [h && `${h} h`, (m || !h) && `${m} min`].filter(Boolean).join(' ')
}
const plural = (count: number, one: string, many: string) => `${formatNumber(count)} ${count === 1 ? one : many}`

const say = (...parts: (string | ReplyPart)[]): ReplyBlock => ({
  type: 'text',
  parts: parts.map((part) => (typeof part === 'string' ? { text: part } : part)),
})
const list = (items: (string | ReplyPart)[][]): ReplyBlock => ({
  type: 'list',
  items: items.map((item) => item.map((part) => (typeof part === 'string' ? { text: part } : part))),
})
const mention = ({ id, name }: Annotation): ReplyPart => ({ text: name, ref: id })
const lineString = (line: Position[]): GeoJSON.LineString => ({ type: 'LineString', coordinates: line })

function reply(
  memory: AskMemory,
  blocks: ReplyBlock[],
  sources: ReplySource[] = [],
  more: Partial<AskReply> = {},
): AskReply {
  return { blocks, sources, memory, ...more }
}

function lastRoute(memory: AskMemory): Route {
  if (!memory.route) throw new AskError('I need a route for that. Ask how far it is between two places first.')
  return memory.route
}
const ends = (route: Route): [Place, Place] => [route.legs[0].from, route.legs[route.legs.length - 1].to]

// ---------------------------------------------------------------- distances

const SLOW_CLOCK = 'The time has no traffic in it and the routing server drives cautiously, so expect to be quicker.'

function routeAnnotation(
  route: Route,
  units: Units,
  id: string,
  index: number,
  colour: string,
  name: string,
): Annotation {
  const [, to] = ends(route)
  return {
    id,
    letter: letterOf(index),
    colour,
    kind: 'route',
    name,
    label: `${to.label} · ${distance(route.metres, units)} · ${duration(route.seconds)}`,
    geometry: lineString(route.line),
    anchor: route.line[route.line.length - 1],
  }
}

/** A leg each in its own colour, labelled where it arrives. */
function legAnnotations(route: Route, units: Units, first = 0): Annotation[] {
  const colours = first ? [TEAL, PURPLE, BLUE] : [AMBER, BLUE, TEAL]
  return route.legs.map((leg, index) =>
    routeAnnotation(
      { ...leg, legs: [leg] },
      units,
      `leg-${first + index}`,
      first + index,
      colours[index % colours.length],
      `${leg.from.name} to ${leg.to.name}`,
    ),
  )
}

async function measureDrive(plan: Extract<Plan, { tool: 'measure_drive' }>, context: ToolContext): Promise<AskReply> {
  context.onStep({ label: 'Finding the places', icon: 'search' })
  const places: Place[] = []
  for (const name of [plan.from, ...(plan.via ?? []), plan.to])
    places.push(await findPlace(name, places[places.length - 1]?.position ?? context.view.center, context))
  context.onStep({ label: 'Measuring the drive', icon: 'route' })
  const route = await driveRoute(places, context)
  const units = unitsOf(...places)
  const annotations = legAnnotations(route, units)
  const [from, to] = ends(route)
  const total = `${distance(route.metres, units)} by road, roughly ${duration(route.seconds)}`
  return reply(
    { route },
    [
      route.legs.length === 1
        ? say(
            'From ',
            { text: from.label },
            ' to ',
            mention({ ...annotations[0], name: to.label }),
            ` is about ${total}.`,
          )
        : say(
            `From ${from.label} to ${to.label} through ${places
              .slice(1, -1)
              .map(({ label }) => label)
              .join(' and ')} is about ${total}.`,
          ),
      ...(route.legs.length > 1
        ? [
            list(
              route.legs.map((leg, i) => [
                mention(annotations[i]),
                ` · ${distance(leg.metres, units)}, ${duration(leg.seconds)}`,
              ]),
            ),
          ]
        : []),
      say(SLOW_CLOCK),
    ],
    [SOURCES.osrm, SOURCES.osm],
    { annotations },
  )
}

/** The point of a line that is farthest from another. */
function farthestApart(line: Position[], other: Position[]): Position {
  const against = simplifyToBudget(other, 200)
  const points = simplifyToBudget(line, 60)
  const gaps = points.map((point) => nearestOnLine(point, against).distance)
  return points[gaps.indexOf(Math.max(...gaps))]
}

async function compareVia(plan: Extract<Plan, { tool: 'compare_via' }>, context: ToolContext): Promise<AskReply> {
  const last = lastRoute(context.memory)
  const [from, to] = ends(last)
  // Compare with the direct drive even when the last answer was itself a detour.
  context.onStep({ label: `Finding ${plan.via}`, icon: 'search' })
  const via = await findPlace(plan.via, last.line[Math.floor(last.line.length / 2)], context)
  context.onStep({ label: 'Measuring both drives', icon: 'route' })
  const direct = last.legs.length === 1 ? last : await driveRoute([from, to], context)
  const detour = await driveRoute([from, via, to], context)
  const units = unitsOf(from, via, to)
  const [metres, seconds] = [detour.metres - direct.metres, detour.seconds - direct.seconds]
  const original: Annotation = {
    ...routeAnnotation(direct, units, 'direct', 0, AMBER, 'original route'),
    label: `Original · ${distance(direct.metres, units)} · ${duration(direct.seconds)}`,
    // Both end at the same door: label the original where it runs on its own.
    anchor: farthestApart(direct.line, detour.line),
  }
  const legs = legAnnotations(detour, units, 1)
  const more = (value: number) => (value >= 0 ? 'more' : 'less')
  return reply(
    { route: direct },
    [
      say(
        `Through ${via.label} it is about ${distance(detour.metres, units)} and ${duration(detour.seconds)}. The `,
        mention(original),
        ` is ${distance(direct.metres, units)} and ${duration(direct.seconds)}.`,
      ),
      list(
        detour.legs.map((leg, i) => [mention(legs[i]), ` · ${distance(leg.metres, units)}, ${duration(leg.seconds)}`]),
      ),
      Math.abs(metres) < 1000
        ? say(`${via.name} is on the way, so it adds next to nothing.`)
        : say(
            `Going through ${via.name} is ${distance(Math.abs(metres), units)} ${more(metres)} and ${duration(Math.abs(seconds))} ${more(seconds)}.`,
          ),
    ],
    [SOURCES.osrm, SOURCES.osm],
    { annotations: [original, ...legs] },
  )
}

async function straightLine(plan: Extract<Plan, { tool: 'straight_line' }>, context: ToolContext): Promise<AskReply> {
  let pair: [Place, Place]
  let drive: Route | undefined
  if (plan.from && plan.to) {
    context.onStep({ label: 'Finding the places', icon: 'search' })
    const from = await findPlace(plan.from, context.view.center, context)
    pair = [from, await findPlace(plan.to, from.position, context)]
  } else {
    drive = lastRoute(context.memory)
    pair = ends(drive)
  }
  context.onStep({ label: 'Measuring a straight line', icon: 'route' })
  const [from, to] = pair
  const units = unitsOf(from, to)
  // The same two ends as the drive, so the two numbers compare.
  const start = drive?.line[0] ?? from.position
  const end = drive?.line[drive.line.length - 1] ?? to.position
  const metres = distanceKm(start, end) * 1000
  const line: Annotation = {
    id: 'straight',
    letter: letterOf(drive ? 1 : 0),
    colour: BLUE,
    kind: 'route',
    name: 'straight line',
    label: `Straight line · ${distance(metres, units)}`,
    geometry: lineString(greatCircleArc(start, end) as Position[]),
    anchor: [0, 0],
    dashed: true,
  }
  const coordinates = (line.geometry as GeoJSON.LineString).coordinates as Position[]
  line.anchor = coordinates[Math.floor(coordinates.length / 2)]
  const road = drive && routeAnnotation(drive, units, 'direct', 0, AMBER, 'by road')
  return reply(
    { ...context.memory },
    [
      say(
        'In a ',
        mention(line),
        `, ${from.label} to ${to.label} is about ${distance(metres, units)}`,
        ...(road
          ? [
              `, against ${distance(drive!.metres, units)} `,
              mention(road),
              `: the road is ${formatNumber(drive!.metres / metres, { maximumFractionDigits: 1 })} times as long.`,
            ]
          : ['.']),
      ),
    ],
    drive ? [SOURCES.osrm] : [SOURCES.osm],
    { annotations: road ? [road, line] : [line] },
  )
}

// ---------------------------------------------------------------- parks

const levelName = (level: ParksPlan['level'], country: 'ca' | 'us') =>
  level === 'national' ? 'national park' : country === 'us' ? 'state park' : 'provincial park'

function parkAnnotation(park: Park, index: number, colour: string, detail?: string): Annotation {
  const box = geometryBounds(park.geometry)
  return {
    id: `park-${index}`,
    letter: letterOf(index),
    colour,
    kind: 'area',
    name: park.name,
    label: detail ? `${park.name} · ${detail}` : park.name,
    geometry: park.geometry,
    anchor: insidePoint(park.geometry) ?? (box ? [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2] : [0, 0]),
  }
}

const area = (hectares: number, country: 'ca' | 'us') =>
  country === 'us'
    ? `${formatNumber(hectares / 0.404686, { maximumFractionDigits: 0 })} acres`
    : hectares >= 1000
      ? `${formatNumber(hectares / 100, { maximumFractionDigits: 0 })} km²`
      : `${formatNumber(hectares, { maximumFractionDigits: hectares < 10 ? 1 : 0 })} ha`
const sourceOf = (country: 'ca' | 'us') => (country === 'us' ? SOURCES.padus : SOURCES.cpcad)

async function parksInRegion(plan: ParksPlan, context: ToolContext): Promise<AskReply> {
  const region = regionById(plan.region ?? '')
  if (!region)
    throw new AskError(`I don't have parks for “${plan.region}”: Canada, its provinces and the US states only.`)
  context.onStep({
    label: `Looking up ${plan.level === 'national' ? 'national' : region.country === 'us' ? 'state' : 'provincial'} parks`,
    icon: 'search',
  })
  const found = await findParks(region.country, plan.level, { region }, context)
  const kind = levelName(plan.level, region.country)
  const memory = { ...context.memory, parks: plan }
  if (!found.length) return reply(memory, [say(`I found no ${kind}s in ${region.name}.`)], [sourceOf(region.country)])
  // National parks are few enough to show whole; a province has hundreds of its own.
  const whole = plan.level === 'national' || found.length <= REGION_PICKS
  const count = whole ? found.length : await countParks(region, plan.level, context)
  context.onStep({ label: 'Highlighting areas', icon: 'area' })
  const shown = whole ? [...found].sort((a, b) => a.name.localeCompare(b.name)) : found.slice(0, REGION_PICKS)
  const annotations = shown.map((park, index) => parkAnnotation(park, index, AMBER))
  return reply(
    memory,
    [
      whole
        ? say(`${region.name} has ${plural(count, kind, `${kind}s`)}:`)
        : say(`${region.name} has ${formatNumber(count)} ${kind}s. The ${shown.length} largest:`),
      list(
        annotations.map((annotation, index) => [
          mention(annotation),
          ` · ${area(shown[index].hectares, region.country)}`,
        ]),
      ),
    ],
    [sourceOf(region.country)],
    { annotations },
  )
}

async function parksNear(plan: ParksPlan, context: ToolContext): Promise<AskReply> {
  context.onStep({ label: `Finding ${plan.near}`, icon: 'search' })
  const place = await findPlace(plan.near ?? '', context.view.center, context)
  if (place.country !== 'ca' && place.country !== 'us')
    throw new AskError('I only have parks for Canada and the United States.')
  const reach = plan.level === 'national' ? 250_000 : 50_000
  const units = unitsOf(place)
  const kind = levelName(plan.level, place.country)
  const found = await findParks(place.country, plan.level, { point: place.position, metres: reach }, context)
  context.onStep({ label: 'Highlighting areas', icon: 'area' })
  const shown = found.slice(0, PICKS)
  const annotations = shown.map((park, index) => parkAnnotation(park, index, colourOf(index)))
  const memory = { ...context.memory, parks: plan }
  if (!shown.length)
    return reply(
      memory,
      [say(`I found no ${kind}s within ${reachText(reach, units)} of ${place.label}.`)],
      [sourceOf(place.country)],
    )
  return reply(
    memory,
    [
      say(
        found.length > shown.length
          ? `The ${shown.length} largest of the ${kind}s within ${reachText(reach, units)} of ${place.label}:`
          : `${plural(found.length, kind, `${kind}s`)} within ${reachText(reach, units)} of ${place.label}:`,
      ),
      list(annotations.map((a, i) => [mention(a), ` · ${area(shown[i].hectares, place.country as 'ca' | 'us')}`])),
    ],
    [sourceOf(place.country), SOURCES.osm],
    { annotations },
  )
}

async function parksAlong(plan: ParksPlan, context: ToolContext): Promise<AskReply> {
  const route = lastRoute(context.memory)
  const [from, to] = ends(route)
  const units = unitsOf(from, to)
  context.onStep({ label: 'Following the route', icon: 'route' })
  const countries = [...new Set([from.country, to.country])].filter((c): c is 'ca' | 'us' => c === 'ca' || c === 'us')
  if (!countries.length) throw new AskError('I only have parks for Canada and the United States.')
  const line = simplifyToBudget(route.line, 400)
  const found: { park: Park; along: number; country: 'ca' | 'us' }[] = []
  for (const country of countries)
    for (const park of await findParks(country, plan.level, { line: route.line, metres: PARK_REACH_M }, context))
      found.push({ park, country, along: nearestOnLine(insidePoint(park.geometry) ?? [0, 0], line).along })
  const kind = levelName(plan.level, countries[0])
  const memory = { ...context.memory, parks: plan }
  const sources = countries.map(sourceOf)
  if (!found.length)
    return reply(memory, [say(`I found no ${kind}s within ${reachText(PARK_REACH_M, units)} of the route.`)], sources)
  context.onStep({ label: 'Highlighting areas', icon: 'area' })
  const shown = found
    .sort((a, b) => b.park.hectares - a.park.hectares)
    .slice(0, PICKS)
    .sort((a, b) => a.along - b.along)
  const annotations = shown.map(({ park }, index) => parkAnnotation(park, index, colourOf(index)))
  return reply(
    memory,
    [
      say(
        `Yes, ${plural(found.length, kind, `${kind}s`)} within ${reachText(PARK_REACH_M, units)} of the route.`,
        found.length > shown.length
          ? ` The ${shown.length} largest, in the order you reach them:`
          : ' In the order you reach them:',
      ),
      list(
        shown.map(({ park, along, country }, i) => [
          mention(annotations[i]),
          ` · ${distance(along, units)} in · ${area(park.hectares, country)}`,
        ]),
      ),
      say("I haven't checked which are open at this time of year, or how far each entrance is from the highway."),
    ],
    sources,
    {
      annotations: [
        { ...routeAnnotation(route, units, 'route', 0, '#94a3b8', 'route'), letter: '', label: '' },
        ...annotations,
      ],
    },
  )
}

// ---------------------------------------------------------------- places

async function findPlaces(plan: Extract<Plan, { tool: 'find_places' }>, context: ToolContext): Promise<AskReply> {
  const plural_ = PLACE_CATEGORIES.find(({ id }) => id === plan.category)?.plural ?? plan.category
  let centre = context.view.center
  let where = 'the middle of the map'
  let units: Units = 'km'
  let near: string | undefined
  if (plan.near) {
    context.onStep({ label: `Finding ${plan.near}`, icon: 'search' })
    const place = await findCentre(plan.near, centre, context)
    ;[centre, where, units] = [place.position, place.label, unitsOf(place)]
    near = /^downtown /i.test(plan.near) ? `downtown ${place.name}` : place.name
  }
  context.onStep({ label: `Looking for ${plural_}`, icon: 'search' })
  // Close in first, then wider until there are enough: the search ranks a full list by fame, not by distance.
  let places: NearbyPlace[] = []
  for (const km of [1, 3, 20]) {
    places = await findNearby(plan.category, boxAround(centre, km), context)
    if (places.length >= PLACE_PICKS) break
  }
  const memory = { ...context.memory, places: { category: plan.category, near } }
  if (!places.length)
    return reply(
      memory,
      [say(`OpenStreetMap has no ${plural_} within ${reachText(20_000, units)} of ${where}.`)],
      [SOURCES.osm],
    )
  context.onStep({ label: 'Putting them on the map', icon: 'place' })
  const shown = places
    .map((place) => ({ ...place, metres: distanceKm(centre, place.position) * 1000 }))
    .sort((a, b) => a.metres - b.metres)
    .slice(0, PLACE_PICKS)
  const annotations = shown.map(
    (place, index): Annotation => ({
      id: `place-${index}`,
      letter: letterOf(index),
      colour: colourOf(index),
      kind: 'place',
      name: place.name,
      label: place.name,
      geometry: { type: 'Point', coordinates: place.position },
      anchor: place.position,
    }),
  )
  return reply(
    memory,
    [
      say(`${plural_.charAt(0).toUpperCase()}${plural_.slice(1)} near ${where}, closest first:`),
      list(
        shown.map(({ street, website, metres }, index) => [
          mention(annotations[index]),
          `${street ? ` · ${street}` : ''} · ${distance(metres, units)} away`,
          ...(website ? [' · ', { text: 'website', href: website }] : []),
        ]),
      ),
      say('These come from OpenStreetMap, which has no prices, vacancies or reviews.'),
    ],
    [SOURCES.osm],
    { annotations },
  )
}

async function showPlace(plan: Extract<Plan, { tool: 'show_place' }>, context: ToolContext): Promise<AskReply> {
  context.onStep({ label: `Finding ${plan.place}`, icon: 'search' })
  const place = await findPlace(plan.place, context.view.center, context)
  const annotation: Annotation = {
    id: 'place-0',
    letter: 'A',
    colour: AMBER,
    kind: 'place',
    name: place.label,
    label: place.label,
    geometry: { type: 'Point', coordinates: place.position },
    anchor: place.position,
  }
  return reply({ ...context.memory }, [say('Here is ', mention(annotation), '.')], [SOURCES.osm], {
    annotations: [annotation],
  })
}

// ---------------------------------------------------------------- layers

/** The parts of a line or point that stand for it when asking what is near a route. */
function touchPoints(geometry: GeoJSON.Geometry): Position[] {
  if (geometry.type === 'Point') return [geometry.coordinates as Position]
  if (geometry.type === 'MultiPoint' || geometry.type === 'LineString') {
    const points = geometry.coordinates as Position[]
    return [points[0], points[Math.floor(points.length / 2)], points[points.length - 1]]
  }
  if (geometry.type === 'MultiLineString')
    return geometry.coordinates.flatMap((line) => touchPoints({ type: 'LineString', coordinates: line }))
  return []
}

function layerAnnotation(item: LayerItem, index: number, detail: string): Annotation {
  const points = touchPoints(item.geometry)
  return {
    id: `item-${index}`,
    letter: letterOf(index),
    colour: colourOf(index),
    kind: item.geometry.type === 'Point' ? 'place' : 'route',
    name: item.title,
    label: `${item.title} · ${detail}`,
    geometry: item.geometry,
    anchor: points[Math.floor(points.length / 2)],
  }
}

const startNote = ({ starts }: LayerItem) =>
  starts
    ? ` (starts ${new Date(`${starts}T12:00:00Z`).toLocaleDateString('en-CA', { day: 'numeric', month: 'short', timeZone: 'UTC' })})`
    : ''

const itemDetail = (item: LayerItem) =>
  `${item.detail.charAt(0).toLowerCase()}${item.detail.slice(1)}${startNote(item)}`

/** What a live layer reports around one place, nearest first. */
async function layerNear(
  layer: LayerId,
  name: string,
  items: readonly LayerItem[],
  context: ToolContext,
): Promise<AskReply> {
  const about = LAYERS[layer]
  const place = await findPlace(name, context.view.center, context)
  const units = unitsOf(place)
  const reach = layer === 'fires' ? NEAR_FIRE_M : NEAR_ROAD_M
  const near = items
    .map((item) => ({
      item,
      metres: Math.min(...touchPoints(item.geometry).map((point) => distanceKm(place.position, point) * 1000)),
    }))
    .filter(({ metres }) => metres <= reach)
    .sort((a, b) => a.metres - b.metres)
  const shown = near.slice(0, PICKS)
  const annotations = shown.map(({ item, metres }, index) => layerAnnotation(item, index, distance(metres, units)))
  const count = `${plural(near.length, about.one, about.many)} within ${reachText(reach, units)} of ${place.label}`
  return reply(
    { ...context.memory },
    near.length
      ? [
          say(near.length > shown.length ? `${count}. The nearest ${shown.length}:` : `${count}, nearest first:`),
          list(
            shown.map(({ item, metres }, i) => [
              mention(annotations[i]),
              ` · ${distance(metres, units)} away: ${itemDetail(item)}`,
            ]),
          ),
        ]
      : [
          say(
            `No ${about.many} within ${reachText(reach, units)} of ${place.label}. `,
            place.country === 'ca'
              ? `The layer is on: ${plural(items.length, about.one, about.many)} elsewhere in B.C.`
              : 'These reports cover B.C. only.',
          ),
        ],
    [about.source, SOURCES.osm],
    { ...(near.length && { annotations }), layers: { [layer]: true } },
  )
}

async function readLayer(
  { layer, near: place, everywhere }: Extract<Plan, { tool: 'read_layer' }>,
  context: ToolContext,
): Promise<AskReply> {
  const about = LAYERS[layer]
  context.onStep({ label: `Turning on ${about.label.toLowerCase()}`, icon: 'layers' })
  const items = await (context.readLayer?.(layer) ?? loadLayer(layer, context))
  context.onStep({ label: "Reading the map's reports", icon: 'search' })
  if (place) return layerNear(layer, place, items, context)
  const route = everywhere ? undefined : context.memory.route
  const layers = { [layer]: true }
  const memory = { ...context.memory }
  const sources = [about.source]
  if (!route) {
    const [west, south, east, north] = context.view.bounds
    const seen = items.filter(({ geometry }) =>
      touchPoints(geometry).some(([lng, lat]) => lng >= west && lng <= east && lat >= south && lat <= north),
    )
    const all = `${plural(items.length, about.one, about.many)} in B.C. right now, ${seen.length === items.length ? 'all' : formatNumber(seen.length)} on this map.`
    return reply(
      memory,
      [say(all, ' Hover one to read it, or ask about a town or a route and I will list what is there.')],
      sources,
      { layers },
    )
  }
  const [from, to] = ends(route)
  const line = simplifyToBudget(route.line, 700)
  const units = unitsOf(from, to)
  const reach = layer === 'fires' ? FIRE_REACH_M : ROAD_REACH_M
  const near = items.flatMap((item) => {
    const spots = touchPoints(item.geometry).map((point) => nearestOnLine(point, line))
    if (!spots.length) return []
    const closest = spots.reduce((a, b) => (b.distance < a.distance ? b : a))
    return closest.distance <= reach ? [{ item, along: Math.min(...spots.map(({ along }) => along)) }] : []
  })
  const covered = 'These reports cover B.C. only.'
  const outside = from.country !== 'ca' || to.country !== 'ca'
  if (!near.length)
    return reply(
      memory,
      [
        say(
          `No ${about.many} within ${reachText(reach, units)} of the route. `,
          outside ? covered : `The layer is on: ${plural(items.length, about.one, about.many)} elsewhere in B.C.`,
        ),
      ],
      sources,
      { layers },
    )
  const shown = [...near]
    .sort((a, b) => Number(b.item.major) - Number(a.item.major) || a.along - b.along)
    .slice(0, PICKS)
    .sort((a, b) => a.along - b.along)
  const annotations = shown.map(({ item, along }, index) => layerAnnotation(item, index, distance(along, units)))
  return reply(
    memory,
    [
      say(
        `Yes, ${plural(near.length, about.one, about.many)} along the way.`,
        near.length > shown.length
          ? ` ${near.some(({ item }) => item.major) ? `Here are ${shown.length}, any major ones among them` : `The first ${shown.length}`}, in the order you reach them:`
          : ' In the order you reach them:',
      ),
      list(
        shown.map(({ item, along }, i) => [
          mention(annotations[i]),
          ` · ${distance(along, units)} in: ${itemDetail(item)}`,
        ]),
      ),
    ],
    sources,
    {
      annotations: [
        { ...routeAnnotation(route, units, 'route', 0, '#94a3b8', 'route'), letter: '', label: '' },
        ...annotations,
      ],
      layers,
    },
  )
}

function setLayer(plan: Extract<Plan, { tool: 'set_layer' }>, context: ToolContext): AskReply {
  context.onStep({ label: 'Changing map layers', icon: 'layers' })
  const { label, source } = LAYERS[plan.layer]
  return reply(
    { ...context.memory },
    [say(`The ${label.toLowerCase()} layer is ${plan.on ? 'on' : 'off'}.`)],
    plan.on ? [source] : [],
    {
      layers: { [plan.layer]: plan.on },
    },
  )
}

export const ABILITIES =
  'I can measure drives and straight lines, compare a detour, outline national, provincial and state parks, find places to stay, eat or fill up near a town, and show B.C. construction, road conditions and wildfires.'

/** Run one plan. Throws `AskError` with a sentence for the person, or an abort. */
export async function runPlan(plan: Plan, context: ToolContext): Promise<AskReply> {
  switch (plan.tool) {
    case 'measure_drive':
      return measureDrive(plan, context)
    case 'compare_via':
      return compareVia(plan, context)
    case 'straight_line':
      return straightLine(plan, context)
    case 'find_parks':
      return plan.alongRoute
        ? parksAlong(plan, context)
        : plan.region
          ? parksInRegion(plan, context)
          : parksNear(plan, context)
    case 'find_places':
      return findPlaces(plan, context)
    case 'read_layer':
      return readLayer(plan, context)
    case 'set_layer':
      return setLayer(plan, context)
    case 'show_place':
      return showPlace(plan, context)
    case 'clear_annotations':
      return reply({}, [say('Cleared the map.')], [], { annotations: [] })
    case 'none':
      return reply({ ...context.memory }, [
        say(
          plan.about
            ? `I have no free live source for ${plan.about}, so I'd only be guessing. ${ABILITIES}`
            : `I don't know how to answer that one yet. ${ABILITIES}`,
        ),
      ])
  }
}
