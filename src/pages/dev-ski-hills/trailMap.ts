/**
 * The painted trail map (`docs/ski-hills.md`, **The trail map**): a picture of the hill standing up on one page, and the
 * hill's own runs and lifts moved onto it, so the page's one set of ski layers draws both maps. DOM-free.
 *
 * A picture lies on a flat map round 0, 0 where nothing else is. It is as wide as a hill a few kilometres across, so
 * the zooms at which names, arrows and signs appear on the ground are right on the page too.
 */
import { groundMetres, type GroundPoint } from '@/lib/geo/terrainFraming'
import type { SkiHill, SkiItem } from './skiHill'
import type { DrawnRoute } from './routePlan'

export const TRAIL_MAP_VERSION = 1

/** `xy` is tenths of a pixel at even steps along the ground; `off` where it goes out of sight and comes back, in turn. */
export interface PictureLine {
  xy: number[]
  off?: number[]
}
export const PICTURE_STYLES = [
  { value: 'painted', label: 'Painted' },
  { value: 'simple', label: 'Simple' },
] as const
export type PictureStyle = (typeof PICTURE_STYLES)[number]['value']
export const pictureStyle = (value: string | null): PictureStyle => (value === 'simple' ? 'simple' : 'painted')

/** Every picture is painted by day, in the last sun and after dark; the map's look says which is shown. */
export const PICTURE_LIGHTS = ['day', 'sunset', 'night'] as const
export type PictureLight = (typeof PICTURE_LIGHTS)[number]
export type PicturePainting = PictureStyle | `${PictureStyle}-${Exclude<PictureLight, 'day'>}`
export const pictureLight = ({ id, dark }: { id: string; dark: boolean }): PictureLight =>
  dark ? 'night' : id === 'golden' ? 'sunset' : 'day'
export const paintingFor = (style: PictureStyle, light: PictureLight): PicturePainting =>
  light === 'day' ? style : `${style}-${light}`

export interface TrailPicture {
  /** `poster` is painted in the browser (`poster/`), with its lines and names in the picture. */
  id: 'hill' | 'closer' | 'poster'
  w: number
  h: number
  /** The way it looks, from north. */
  bearing: number
  images: Record<PicturePainting, string>
  /** The runs this closer picture is for, which cannot be made out on the whole hill's. */
  clearer?: string[]
  runs: Record<string, { parts: PictureLine[]; profile?: PictureLine }>
  lifts: Record<string, PictureLine>
  /** Outlines of the areas that can be seen. */
  areas: Record<string, number[][]>
  /** Left out where the extent is only the model's. */
  boundary?: PictureLine
  /** Where the named peaks and places in sight stand, in tenths of a pixel. */
  places?: Record<string, [number, number]>
  /** Where the lamp posts stand, in the order of the hill's file: null for one out of sight. */
  floodlights?: ([number, number] | null)[]
}

export interface TrailMap {
  version: number
  hill: string
  osmDate: string
  /** What the page goes on in above and below the picture. */
  colors: Record<PicturePainting, { sky: string; foot: string }>
  pictures: TrailPicture[]
}

/** The picture's width in degrees, which at the equator are the same both ways to within a thousandth. */
const WIDE = 0.05

type Place = [number, number]
const placeOn = ({ w, h }: TrailPicture, x: number, y: number): Place => [
  ((x - w / 2) / w) * WIDE,
  ((h / 2 - y) / w) * WIDE,
]

/** The corners of the picture, clockwise from the top left, as an image source takes them. */
export function pictureCorners(picture: TrailPicture): [Place, Place, Place, Place] {
  const { w, h } = picture
  return [placeOn(picture, 0, 0), placeOn(picture, w, 0), placeOn(picture, w, h), placeOn(picture, 0, h)]
}

const PIXELS_AT_ZERO = 512 / 360

/**
 * Keeps the picture across the whole width of the map, and most of its height in it: no one can lose it. A poster is a
 * page (`whole`), so it may be seen in full with room beside it.
 */
export function withinPicture(
  { w, h }: TrailPicture,
  center: { lng: number; lat: number },
  zoom: number,
  view: { width: number; height: number; slack: number; maxZoom: number; whole?: boolean },
): { center: { lng: number; lat: number }; zoom: number } {
  const fitsAcross = view.width / WIDE
  const fitsUp = view.height / ((WIDE * h) / w)
  const least = Math.log2((view.whole ? Math.min(fitsAcross, fitsUp) * 0.94 : fitsAcross) / PIXELS_AT_ZERO)
  const to = Math.min(Math.max(zoom, least), Math.max(least, view.maxZoom))
  const degree = PIXELS_AT_ZERO * 2 ** to
  const across = Math.max(0, (WIDE - view.width / degree) / 2)
  const up = Math.max(0, ((WIDE * h) / w - view.height / degree) / 2) + (view.slack * view.height) / degree
  const clamp = (value: number, most: number) => Math.max(-most, Math.min(most, value))
  return { center: { lng: clamp(center.lng, across), lat: clamp(center.lat, up) }, zoom: to }
}

/** The page above and below the picture, which fades into these colours at its edges. */
export function pageBands(picture: TrailPicture, colors: { sky: string; foot: string }): GeoJSON.FeatureCollection {
  const [[west, top], , [east, bottom]] = pictureCorners(picture)
  const band = (color: string, from: number, to: number): GeoJSON.Feature => ({
    type: 'Feature',
    properties: { id: color, color },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [west * 2, from],
          [east * 2, from],
          [east * 2, to],
          [west * 2, to],
          [west * 2, from],
        ],
      ],
    },
  })
  return { type: 'FeatureCollection', features: [band(colors.foot, -1, bottom), band(colors.sky, top, 1)] }
}

/** The whole of a picture, for a poster to open on. `headroom`: room left above it, as a share of its height. */
export const wholePicture = (picture: TrailPicture, headroom = 0): GroundPoint[] =>
  pictureCorners(picture).map(([x, y]): GroundPoint => [x, y > 0 ? y * (1 + 2 * headroom) : y, 0])

/** Which of a poster's copies, each half the one before, to draw at a zoom: the smallest that is still sharp. */
export function copyFor(picture: TrailPicture, zoom: number, dots: number, screenDots: number, copies: number): number {
  const shown = (WIDE * PIXELS_AT_ZERO * 2 ** zoom * screenDots) / picture.w
  return Math.max(0, Math.min(copies - 1, Math.floor(Math.log2(dots / shown) + 0.15)))
}

/** The box round the picture's runs and lifts, or its middle `share`: a narrow screen opens on that, large enough to read. */
export function pictureMiddle(picture: TrailPicture, share = 1): GroundPoint[] {
  const { w, h } = picture
  const box = { left: w, right: 0, top: h, bottom: 0 }
  const lines = [...Object.values(picture.runs).flatMap(({ parts }) => parts), ...Object.values(picture.lifts)]
  for (const { xy } of lines)
    for (let i = 0; i < xy.length; i += 2) {
      const x = Math.min(w, Math.max(0, xy[i] / 10))
      const y = Math.min(h, Math.max(0, xy[i + 1] / 10))
      box.left = Math.min(box.left, x)
      box.right = Math.max(box.right, x)
      box.top = Math.min(box.top, y)
      box.bottom = Math.max(box.bottom, y)
    }
  const middle = (box.left + box.right) / 2
  const half = ((box.right - box.left) / 2) * share
  return [
    [middle - half, box.top],
    [middle + half, box.top],
    [middle + half, box.bottom],
    [middle - half, box.bottom],
  ].map(([x, y]): GroundPoint => [...placeOn(picture, x, y), 0])
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
export const looking = (bearing: number) => `looking ${COMPASS[Math.round(bearing / 45) % 8]}`
/** The ways to look at a poster, from north. */
export const WAYS = COMPASS.map((name, i) => ({ value: `${i * 45}`, label: `Looking ${name}` }))

const pointsOf = (picture: TrailPicture, xy: readonly number[]): Place[] =>
  Array.from({ length: xy.length / 2 }, (_, i) => placeOn(picture, xy[i * 2] / 10, xy[i * 2 + 1] / 10))

/** A line cut where the ground hides it: every stretch, seen or not, with its ends shared so none stands apart. */
function stretches(count: number, off: readonly number[] = []): Array<{ from: number; to: number; seen: boolean }> {
  const cuts = [0, ...off, count]
  return cuts.slice(1).flatMap((to, i) => {
    const from = cuts[i]
    return to > from ? [{ from, to: Math.min(to + 1, count), seen: i % 2 === 0 }] : []
  })
}

/** The stretches long enough to draw that can be seen. */
const inSight = (count: number, off?: readonly number[]) =>
  stretches(count, off).filter(({ seen, from, to }) => seen && to - from > 1)

/** How far along a line each of its points is, as a share of the whole. */
export function shares(line: readonly GroundPoint[]): number[] {
  const at = [0]
  for (let i = 1; i < line.length; i++) at.push(at[i - 1] + groundMetres(line[i - 1], line[i]))
  const whole = at[at.length - 1] || 1
  return at.map((d) => d / whole)
}

const between = (a: number, b: number, t: number) => a + (b - a) * t

/** The picture's points of a line, each with its true height. */
function raised(picture: TrailPicture, xy: readonly number[], line: readonly GroundPoint[]): GroundPoint[] {
  const at = shares(line)
  let next = 1
  return pointsOf(picture, xy).map(([x, y], i, all) => {
    const share = i / (all.length - 1)
    while (next < line.length - 1 && at[next] < share) next++
    const t = Math.min(1, Math.max(0, (share - at[next - 1]) / (at[next] - at[next - 1] || 1)))
    return [x, y, between(line[next - 1][2], line[next][2], t)]
  })
}

/** The hill as its picture shows it: the same runs and lifts, only what is in sight, in the picture's places. */
export function hillOnPicture(hill: SkiHill, picture: TrailPicture): SkiHill {
  const boundary = picture.boundary
  const seenParts = (drawn: PictureLine, line: readonly GroundPoint[]) => {
    const points = raised(picture, drawn.xy, line)
    return inSight(points.length, drawn.off).map(({ from, to }) => points.slice(from, to))
  }
  const corners = pictureCorners(picture).map(([x, y]): GroundPoint => [x, y, 0])
  return {
    ...hill,
    // The ends of the hill, for the layers' own measure of it, where no boundary is drawn.
    boundary: boundary ? pointsOf(picture, boundary.xy).map(([x, y]): GroundPoint => [x, y, 0]) : corners,
    boundaryParts: boundary ? seenParts(boundary, hill.boundary) : [],
    // The boundary's signs stand on the ground just outside it, which on the page can be the sky.
    approximateExtent: true,
    areas: [],
    runs: hill.runs.flatMap((run) => {
      const drawn = picture.runs[run.id]
      if (!drawn) return []
      const parts = run.parts.flatMap((part, i) =>
        seenParts(drawn.parts[i], part.line).map((line) => ({ ...part, line })),
      )
      const profile = raised(picture, (drawn.profile ?? drawn.parts[0]).xy, run.profile ?? run.parts[0].line)
      return parts.length ? [{ ...run, parts, profile }] : []
    }),
    lifts: hill.lifts.flatMap((lift) => {
      const drawn = picture.lifts[lift.id]
      return drawn ? [{ ...lift, line: raised(picture, drawn.xy, lift.line) }] : []
    }),
    places: (hill.places ?? []).flatMap((place) => {
      const at = picture.places?.[place.id]
      return at ? [{ ...place, at: placeOn(picture, at[0] / 10, at[1] / 10) }] : []
    }),
    floodlights: hill.floodlights && {
      ...hill.floodlights,
      posts: hill.floodlights.posts.flatMap((post, i) => {
        const at = picture.floodlights?.[i]
        return at ? [{ ...post, at: placeOn(picture, at[0] / 10, at[1] / 10) }] : []
      }),
    },
  }
}

/** The page's items with the picture's own runs and lifts in them, keeping every title. What it does not show is left out. */
export function itemsOnPicture(items: readonly SkiItem[], shown: SkiHill, picture: TrailPicture): SkiItem[] {
  const runs = new Map(shown.runs.map((run) => [run.id, run]))
  const lifts = new Map(shown.lifts.map((lift) => [lift.id, lift]))
  return items.flatMap((item): SkiItem[] => {
    if (item.type === 'run') {
      const run = runs.get(item.id)
      return run ? [{ ...item, run, points: run.parts.flatMap((part) => part.line) }] : []
    }
    if (item.type === 'lift') {
      const lift = lifts.get(item.id)
      return lift ? [{ ...item, lift, points: lift.line }] : []
    }
    if (item.type === 'boundary')
      return picture.boundary ? [{ ...item, points: (shown.boundaryParts ?? []).flat() }] : []
    const rings = picture.areas[item.id]
    return rings
      ? [{ ...item, points: rings.flatMap((xy) => pointsOf(picture, xy).map(([x, y]): GroundPoint => [x, y, 0])) }]
      : []
  })
}

/** The stretches the ground hides, drawn as dots: a run goes on behind the ridge rather than ending at it. */
export function hiddenLines(hill: SkiHill, picture: TrailPicture): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const { w, h } = picture
  const inside = (xy: readonly number[], i: number) =>
    xy[i * 2] > 0 && xy[i * 2 + 1] > 0 && xy[i * 2] < w * 10 && xy[i * 2 + 1] < h * 10
  const lines = [
    ...hill.runs.flatMap((run) =>
      (picture.runs[run.id]?.parts ?? []).map((drawn, i) => ({ drawn, rating: run.parts[i].rating ?? 'none' })),
    ),
    ...hill.lifts.flatMap((lift) =>
      picture.lifts[lift.id] ? [{ drawn: picture.lifts[lift.id], rating: 'lift' as const }] : [],
    ),
  ]
  return {
    type: 'FeatureCollection',
    features: lines.flatMap(({ drawn, rating }) => {
      const points = pointsOf(picture, drawn.xy)
      return stretches(points.length, drawn.off)
        .filter(({ seen, from, to }) => !seen && to - from > 1 && inside(drawn.xy, from) && inside(drawn.xy, to - 1))
        .map(({ from, to }) => ({
          type: 'Feature' as const,
          properties: { rating },
          geometry: { type: 'LineString' as const, coordinates: points.slice(from, to) },
        }))
    }),
  }
}

export function areaOnPicture(picture: TrailPicture, id: string | null): GeoJSON.FeatureCollection | null {
  const rings = id === null ? undefined : picture.areas[id]
  return rings
    ? {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { id },
            geometry: { type: 'MultiPolygon', coordinates: rings.map((xy) => [pointsOf(picture, xy)]) },
          },
        ],
      }
    : null
}

/** Whether any of a run, lift, area or the boundary can be seen in a picture. */
export function pictureShows(picture: TrailPicture, { type, id }: Pick<SkiItem, 'type' | 'id'>): boolean {
  if (type === 'boundary') return picture.boundary !== undefined
  if (type === 'area') return id in picture.areas
  if (type === 'lift') return id in picture.lifts
  return (picture.runs[id]?.parts ?? []).some(({ xy, off }) => inSight(xy.length / 2, off).length > 0)
}

/** What is chosen, as lines to light under a poster's own drawing of it. */
export function chosenLines(picture: TrailPicture, item: SkiItem | null): GeoJSON.FeatureCollection {
  const lines =
    item?.type === 'run'
      ? (picture.runs[item.id]?.parts ?? [])
      : item?.type === 'lift' && picture.lifts[item.id]
        ? [picture.lifts[item.id]]
        : item?.type === 'boundary' && picture.boundary
          ? [picture.boundary]
          : []
  return {
    type: 'FeatureCollection',
    features: lines.flatMap(({ xy, off }) => {
      const points = pointsOf(picture, xy)
      return inSight(points.length, off).map(({ from, to }) => ({
        type: 'Feature' as const,
        properties: { id: item?.id },
        geometry: { type: 'LineString' as const, coordinates: points.slice(from, to) },
      }))
    }),
  }
}

/** Every run and lift that can be pressed on a poster. */
export const pressLines = (picture: TrailPicture, items: readonly SkiItem[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: items.flatMap((item) =>
    item.type === 'run' || item.type === 'lift' ? chosenLines(picture, item).features : [],
  ),
})

/** The hill for a picture's legend: only what that picture draws. */
export const legendHill = (hill: SkiHill, picture: TrailPicture): SkiHill => ({
  ...hill,
  boundary: picture.boundary ? hill.boundary : [],
  runs: hill.runs.filter(({ id }) => id in picture.runs),
  lifts: hill.lifts.filter(({ id }) => id in picture.lifts),
  areas: [],
})

/** The picture to open for a choice: the closer one for the runs it was made for, else the open one if it has it. */
export function pictureFor(map: TrailMap, item: string | null, open: TrailPicture['id']): TrailPicture['id'] {
  if (item === null || open === 'poster') return open
  const closer = map.pictures.find(({ clearer }) => clearer?.includes(item))
  if (closer) return closer.id
  const now = map.pictures.find(({ id }) => id === open)
  return now && (item in now.runs || item in now.lifts || item in now.areas) ? open : 'hill'
}

/** A place this near a run or lift is on it, in metres. */
const ON_THE_LINE_M = 40

/**
 * Turns a place on the ground into its place on the picture, by the run or lift it is on; null for one on none. So the
 * profile's marker and a planned route, which follow runs and lifts, are drawn on the picture too.
 */
export function placesOnPicture(
  hill: SkiHill,
  picture: TrailPicture,
): (at: readonly [number, number, ...number[]], only?: string | null) => Place | null {
  const lines = [
    ...hill.runs.flatMap(({ id, parts }) => parts.map(({ line }, i) => ({ id, line, on: picture.runs[id]?.parts[i] }))),
    ...hill.lifts.map(({ id, line }) => ({ id, line, on: picture.lifts[id] })),
  ].flatMap(({ id, line, on }) => (on ? [{ id, line, on: pointsOf(picture, on.xy), at: shares(line) }] : []))
  const north = 111_195
  const east = north * Math.cos((hill.boundary[0][1] * Math.PI) / 180)
  return ([lng, lat], only = null) => {
    let best = { off: ON_THE_LINE_M, place: null as Place | null }
    for (const { id, line, on, at } of lines) {
      if (only !== null && id !== only) continue
      for (let i = 1; i < line.length; i++) {
        const ax = (line[i - 1][0] - lng) * east
        const ay = (line[i - 1][1] - lat) * north
        const dx = (line[i][0] - lng) * east - ax
        const dy = (line[i][1] - lat) * north - ay
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)))
        const off = Math.hypot(ax + dx * t, ay + dy * t)
        if (off >= best.off) continue
        const step = between(at[i - 1], at[i], t) * (on.length - 1)
        const j = Math.min(on.length - 2, Math.floor(step))
        best = {
          off,
          place: [between(on[j][0], on[j + 1][0], step - j), between(on[j][1], on[j + 1][1], step - j)],
        }
      }
    }
    return best.place
  }
}

/** A planned route along the picture's runs and lifts. */
export function routeOnPicture(route: DrawnRoute | null, place: ReturnType<typeof placesOnPicture>): DrawnRoute | null {
  if (!route) return null
  return {
    line: route.line.flatMap((point): GroundPoint[] => {
      const at = place(point)
      return at ? [[...at, point[2]]] : []
    }),
    start: route.start && place(route.start),
    finish: route.finish && place(route.finish),
  }
}
