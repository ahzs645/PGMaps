/**
 * How the UNBC indoor map looks and is named on every surface: the web page at desktop and
 * phone widths, and PGMaps Field. Names, view labels, colours, the legend and the light and
 * dark appearance come from here, so a change is made once. No DOM, network or React.
 */
export const indoorMap = {
  id: 'unbc',
  title: 'UNBC campus',
  place: 'Prince George',
  summary: 'Floor plans, rooms and walking directions',
  topic: 'Indoor maps',
} as const

export type IndoorView = 'campus' | '3d' | 'plan'

/** The map opens outdoors unless a link names a floor, a room or a trip. */
export const DEFAULT_INDOOR_VIEW: IndoorView = 'campus'

/**
 * Outdoors, and a floor at an angle or from above. The phone offers the three as one control; the web
 * puts Campus in a bar with the floors and the two angles beside it. Both use these labels.
 */
export const indoorViews = [
  { value: 'campus', label: 'Campus' },
  { value: '3d', label: '3D' },
  { value: 'plan', label: 'Plan' },
] as const satisfies readonly { value: IndoorView; label: string }[]

/** How the buildings and their floors are drawn: in the plan's own colours, or in what each is really built of. */
export type BuildingLook = 'simple' | 'real'
export const buildingLooks = [
  { value: 'simple', label: 'Simple' },
  { value: 'real', label: 'Real materials' },
] as const satisfies readonly { value: BuildingLook; label: string }[]

export const sportRoom = '14-200'
/** Keep the sign code visible on a path, including the trail into the sport centre. */
export const pathDetail = (id: string) => (id === sportRoom ? 'Entrance · Trail L02' : 'Campus path · ' + id)

/** What people most often look for, each a search that has results in the directory. */
export const quickSearches = [
  { label: 'Library', query: 'library' },
  { label: 'Food', query: 'dining' },
  { label: 'Coffee', query: 'coffee' },
  { label: 'Bookstore', query: 'bookstore' },
  { label: 'Lecture halls', query: 'lecture' },
  { label: 'Washrooms', query: 'washroom' },
  { label: 'Lockers', query: 'lockers' },
  { label: 'Parking', query: 'parking' },
  { label: 'Bus', query: 'bus shelter' },
  { label: 'Bikes', query: 'bike' },
] as const
export type QuickSearch = (typeof quickSearches)[number]['label']

/**
 * What the campus map draws over the street basemap. Start and end match the A and B the floor
 * drawings mark, so a trip's ends look the same on the map and inside. Buildings in dark
 * appearance are the light colours seen through the drawings' filter (`drawnColour`), as the web
 * map's 3D campus model is.
 */
export function campusPalette(dark: boolean) {
  return dark
    ? {
        road: '#405057',
        building: drawnColour('#bcd6df', true),
        buildingOutline: drawnColour('#86a8b4', true),
        /** Those without a model of their own, in real materials. */
        built: { fill: '#55534e', line: '#6d6a64' },
        path: '#72d4cc',
        route: { outdoors: '#6f9bff', indoors: '#b48cf0', current: '#3dbbff' },
        badge: { building: '#173b52', bus: '#087b74', start: '#00665b', end: '#9c3155', text: '#ffffff' },
        chosen: '#6f9bff',
      }
    : {
        road: '#d2d6cd',
        building: '#bcd6df',
        buildingOutline: '#86a8b4',
        built: { fill: '#c9c5bc', line: '#9b978e' },
        path: '#32998e',
        route: { outdoors: '#2460d3', indoors: '#8851ca', current: '#00a3ff' },
        badge: { building: '#173b52', bus: '#087b74', start: '#00665b', end: '#9c3155', text: '#ffffff' },
        chosen: '#275ccb',
      }
}

/**
 * A walking path by how steep it is: the network's own teal where it is gentle, then yellow to a
 * dark red. Lightness falls with the grade, so the order also reads without telling the hues apart.
 * The classes are `slopeClasses` (campusGround.ts).
 */
export const slopeColours = {
  gentle: '#3fb8a9',
  ramp: '#f4c934',
  steep: '#ee7d23',
  'very-steep': '#b3161b',
  unmeasured: '#8f9a9e',
} as const

/**
 * The floor drawings' own light colours. The campus drawing's come from OpenIndoorMaps' scene
 * export (`scripts/indoor/export-campus-scene.mjs`, `roomUseColor` in
 * `app/indoor-project/room-block-view.ts`, the renderer's labels and route) and were checked against
 * the pinned tiles; PGMaps' own floor renderer (`interiorScene.ts`) draws with the same ones, so a
 * Sport Centre floor and a main-campus floor read as one map.
 */
export const drawingColours = {
  /** Behind the drawing. */
  paper: '#f6f8fa',
  /** A floor plate that is not a walking area. */
  floor: '#f7f7f5',
  /** Corridors, lobbies and other walking areas. */
  walkway: '#dcebf2',
  staff: '#dfb6bd',
  wallTop: '#deded9',
  wallSide: '#a3a3a0',
  glassFrame: '#557e8c',
  /** Openings in a wall. */
  opening: '#9ecbf1',
  stairs: '#c8ded2',
  treads: '#bdd5c9',
  lockers: '#ff8a00',
  lockerSide: '#c55d11',
  /** The desks and counters of the Sport Centre. */
  counter: '#cdb48f',
  counterSide: '#a28a66',
  /** Room-use tints, by the names OpenIndoorMaps reads them from. */
  rooms: {
    teaching: '#ffce7c',
    lab: '#bba9e6',
    study: '#a1d9bf',
    meeting: '#ffdb95',
    office: '#c9b9ed',
    retail: '#eab9d4',
    dining: '#f7cea0',
    suite: '#dcd7ed',
    other: '#f1f2f4',
  },
  /** A room number's chip and text, and the ring round the chosen one. */
  label: '#ffffff',
  labelText: '#203f49',
  selection: '#00629d',
  route: '#073bb9',
  routeCasing: '#ffffff',
  current: '#0088eb',
  start: '#00665b',
  end: '#9c3155',
  lift: '#215476',
  liftUnsure: '#8e561a',
  /** Areas nobody can go through now, and those a trip goes round where it can. */
  closed: '#b3261e',
  avoid: '#a15c00',
  /** A lift's car. Stronger than any room, so that it is found before them. */
  liftCar: '#9a68b4',
  liftCarUnsure: '#c08a4e',
} as const

// The floor drawings come with their colours built in: the campus viewer is a pinned package and
// its tiles carry a colour per vertex. Dark appearance therefore redraws them through one filter,
// the same on the web and in the phone's web views, and everything else asks `drawnColour` what a
// drawing colour becomes, so the page behind a drawing and a legend swatch always match it.
const DRAWING_PAPER = drawingColours.paper
// Nearly a full inversion, turned back to the colours' own hues. Short of a full one, so the paper
// is a dark grey rather than black and the white chips do not glare; less desaturated than that,
// pale room tints become heavy browns and purples.
const DARK_INVERT = 0.9
const DARK_SATURATE = 0.8
const DARK_FILTER = `invert(${DARK_INVERT}) hue-rotate(180deg) saturate(${DARK_SATURATE})`

type Rgb = [number, number, number]

function channels(colour: string): Rgb {
  const value = parseInt(colour.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

// The web overlay shades a room with black. MapLibre Native shades the
// material itself so the highlight also covers the raised roof at any pitch.
export const selectedRoomOpacity = 0.28
export function selectedRoomColour(tint: string) {
  return (
    '#' +
    channels(tint)
      .map((c) =>
        Math.round(c * (1 - selectedRoomOpacity))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

const clamp = (c: number) => Math.min(255, Math.max(0, c))

/**
 * What the dark filter does to one 0–255 sRGB colour, step by step as the filter list reads and as
 * browsers apply it: each function on sRGB values, clamped between functions. Unrounded.
 */
export function drawnRgb([red, green, blue]: readonly number[], dark: boolean): Rgb {
  if (!dark) return [red, green, blue]
  // invert(a)
  const [r, g, b] = [red, green, blue].map((c) => clamp(255 * DARK_INVERT + c * (1 - 2 * DARK_INVERT)))
  // hue-rotate(180deg)
  const [r2, g2, b2] = [
    clamp(-0.574 * r + 1.43 * g + 0.144 * b),
    clamp(0.426 * r + 0.43 * g + 0.144 * b),
    clamp(0.426 * r + 1.43 * g - 0.856 * b),
  ]
  // saturate(s)
  const s = DARK_SATURATE
  return [
    clamp((0.213 + 0.787 * s) * r2 + (0.715 - 0.715 * s) * g2 + (0.072 - 0.072 * s) * b2),
    clamp((0.213 - 0.213 * s) * r2 + (0.715 + 0.285 * s) * g2 + (0.072 - 0.072 * s) * b2),
    clamp((0.213 - 0.213 * s) * r2 + (0.715 - 0.715 * s) * g2 + (0.072 + 0.928 * s) * b2),
  ]
}

/** The plate of a sign over a room, like WC or a room's icon, with what is written or drawn on it. A logo is drawn for
 * white and keeps the light one. */
export const signPlate = (dark: boolean) =>
  dark
    ? { fill: '#2d5566', rim: '#7fb0c2', text: '#dfe9ec', icon: '#dfe9ec' }
    : { fill: '#ffffff', rim: '#8fb3c2', text: '#2d6378', icon: '#1f4e5f' }

/** The colour a floor drawing's own colour is shown as: itself in light, filtered in dark. */
export function drawnColour(colour: string, dark: boolean) {
  if (!dark) return colour
  return (
    '#' +
    drawnRgb(channels(colour), true)
      .map((c) => Math.round(c).toString(16).padStart(2, '0'))
      .join('')
  )
}

/**
 * How a floor drawing is presented. `paper` goes behind the drawing inside the filtered element;
 * `filter` is the CSS filter for that element; `surface` is the colour the paper ends up as, for
 * anything outside the filter (a native view behind a web view, a status bar's style).
 */
export function drawingAppearance(dark: boolean) {
  return {
    paper: DRAWING_PAPER,
    filter: dark ? DARK_FILTER : undefined,
    surface: drawnColour(DRAWING_PAPER, dark),
    /** Whether what the person sees behind the controls is dark. */
    dark,
  }
}

export interface IndoorLegendEntry {
  id: string
  label: string
  colour: string
  symbol: 'area' | 'line' | 'dash' | 'point'
}

const campusRooms: [keyof typeof drawingColours.rooms, string][] = [
  ['teaching', 'Classrooms and lecture halls'],
  ['lab', 'Labs and research'],
  ['study', 'Library and study'],
  ['meeting', 'Meeting rooms and lounges'],
  ['office', 'Offices'],
  ['retail', 'Retail'],
  ['dining', 'Dining'],
  ['suite', 'Shared suites'],
  ['other', 'Other rooms'],
]

/**
 * The key for one view. Only what the view really draws, with a meaning the data supports:
 * a route's rows appear only while a route is shown. In 3D and Plan, `facility` keys a Sport
 * Centre or Forestry Laboratory floor (PGMaps' own drawing) instead of the main campus drawing.
 */
export function indoorLegend(
  view: IndoorView,
  options: { dark: boolean; route: boolean; facility?: boolean; thresholds?: boolean; lockers?: boolean },
): IndoorLegendEntry[] {
  const { dark, route } = options
  const palette = campusPalette(dark)
  const entries: IndoorLegendEntry[] = []
  if (view === 'campus') {
    entries.push(
      { id: 'building', label: 'Buildings', colour: palette.building, symbol: 'area' },
      { id: 'path', label: 'Walking paths', colour: palette.path, symbol: 'line' },
      { id: 'approach', label: 'Entrance links', colour: palette.path, symbol: 'dash' },
    )
    if (route)
      entries.push(
        { id: 'route-outdoors', label: 'Route outdoors', colour: palette.route.outdoors, symbol: 'line' },
        { id: 'route-indoors', label: 'Route indoors', colour: palette.route.indoors, symbol: 'line' },
        { id: 'route-current', label: 'Current step', colour: palette.route.current, symbol: 'line' },
      )
    return entries
  }
  const drawn = (colour: string) => drawnColour(colour, dark)
  const c = drawingColours
  if (options.facility) {
    // interiorScene: the floor plate, its stairs and, in 3D, its doorways.
    entries.push(
      { id: 'floor', label: 'Floor', colour: drawn(c.walkway), symbol: 'area' },
      { id: 'stairs', label: 'Stairs', colour: drawn(c.stairs), symbol: 'area' },
    )
    if (options.thresholds ?? view === '3d')
      entries.push({ id: 'doorway', label: 'Doorways', colour: drawn(c.opening), symbol: 'area' })
    if (route) entries.push({ id: 'route', label: 'Route', colour: drawn(c.route), symbol: 'line' })
    return entries
  }
  entries.push(
    { id: 'walkway', label: 'Walking areas', colour: drawn(c.walkway), symbol: 'area' },
    { id: 'staff', label: 'Staff areas', colour: drawn(c.staff), symbol: 'area' },
  )
  if (options.lockers) entries.push({ id: 'lockers', label: 'Lockers', colour: drawn(c.lockers), symbol: 'area' })
  entries.push(
    ...campusRooms.map(
      ([id, label]): IndoorLegendEntry => ({
        id: 'room-' + id,
        label,
        colour: drawn(c.rooms[id]),
        symbol: 'area',
      }),
    ),
    { id: 'lift', label: 'Lifts', colour: drawn(c.lift), symbol: 'point' },
    { id: 'lift-unsure', label: 'Lifts · check service', colour: drawn(c.liftUnsure), symbol: 'point' },
  )
  if (route)
    entries.push(
      { id: 'route', label: 'Route', colour: drawn(c.route), symbol: 'line' },
      { id: 'route-current', label: 'Current step', colour: drawn(c.current), symbol: 'line' },
      { id: 'start', label: 'Start', colour: drawn(c.start), symbol: 'point' },
      { id: 'end', label: 'End', colour: drawn(c.end), symbol: 'point' },
    )
  return entries
}

/** One colour for each type of indoor path, light and dark, for showing them all together. Alternates are also dashed. */
export const pathTypes = [
  { kind: 'main', label: 'Main', colour: ['#7733ad', '#d9b7ff'] },
  { kind: 'doors', label: 'Doors', colour: ['#c2410c', '#fdba74'] },
  { kind: 'entrances', label: 'Entrances', colour: ['#0f766e', '#5eead4'] },
  { kind: 'alternate', label: 'Alternates', colour: ['#be185d', '#f9a8d4'] },
] as const

/** The floors whose lecture theatre has seats, which need its real materials (`seats` in `indoor-halls.json`). */
export const seatedFloors: ReadonlySet<string> = new Set(['2', '3'])
