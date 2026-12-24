/**
 * One map of the campus plan on a page: the campus drawing, or what surrounds it, under the layers of
 * `planMaps.ts`. North is up. No DOM.
 */
import { hatchLines, type DrawOp, type Point } from '@/lib/mapSheet/drawOps'
import type { CampusSite } from './campusSite'
import { mapToSite } from './campusSite'
import { area, CAMPUS, fitWith, surround, swatch, text, type Key, type PageOptions, type PlanPage } from './floorPlan'
import { pointsOf, type CampusPlan, type PlanFeature } from './planLayers'
import { buildingRows, type PlanLook, type PlanMap, type PlanMapLayer } from './planMaps'

export const PLAN_MAP_NOTICE =
  'A map from PGMaps, drawn after UNBC’s Campus Master Plan 2040 (2019). It is not an official UNBC map.'
const PROPOSED = 'It shows what the plan proposes, not what is there now. '
const CITY =
  'Roads: City of Prince George. Rivers: Province of British Columbia. Both under an Open Government Licence. '

const INK = '#1d1d1f'
const WOODS = '#9bbf86'
const KERB = '#8b8f8d'
const STALL = '#bfc2c0'
const BUILDING = '#dcdcdc'
const WALL = '#3c3c3c'
export const proposedLook: PlanLook = { colour: '#f3e2c3', edge: '#6b5a3a', width: 0.7, dash: [2.4, 1.4] }
/** The edges of the campus drawing in metres east and north of its origin. */
export const CAMPUS_FRAME = { west: -450, east: 365, south: -708, north: 340 }

/** The buildings UNBC gives no number on its maps. */
const unnumbered: Record<string, string[]> = {
  '02': ['Power', 'Plant'],
  '11': ['Forestry', 'Laboratory'],
  '12': ['Maintenance'],
  '16': ['Childcare', 'Centre'],
  '17': ['Residence 1', '(Neyoh)'],
  '18': ['Residence 2', '(Keyoh)'],
  '19': ['Bioenergy', 'Plant'],
  '20': ['Facilities'],
}

/** A closed ring round a point. */
const ring = ([x, y]: Point, r: number, steps = 48): Point[] =>
  Array.from({ length: steps }, (_, i): Point => {
    const a = (2 * Math.PI * i) / steps
    return [x + r * Math.cos(a), y + r * Math.sin(a)]
  })
const boxOf = (points: readonly Point[]) => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of points) {
    if (x < x0) x0 = x
    if (y < y0) y0 = y
    if (x > x1) x1 = x
    if (y > y1) y1 = y
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** The city's roads and rivers, for the maps beyond the campus: `campus-region.json`. */
export interface CityBase {
  main: [number, number][][]
  streets: [number, number][][]
  water: [number, number][][][]
}

/** BC Albers, in metres: the province's own projection, so its shape is the one people know. */
function albers([lng, lat]: readonly [number, number]): Point {
  const rad = Math.PI / 180
  const [a, b, middle] = [Math.sin(50 * rad), Math.sin(58.5 * rad), Math.sin(45 * rad)]
  const n = (a + b) / 2
  const c = 1 - a * a + 2 * n * a
  const radius = (sin: number) => (6371000 * Math.sqrt(c - 2 * n * sin)) / n
  const turn = n * (lng + 126) * rad
  const r = radius(Math.sin(lat * rad))
  return [r * Math.sin(turn), r * Math.cos(turn) - radius(middle)]
}

/** A line moved sideways on the page, to its right as it runs. */
function moved(line: readonly Point[], by: number): Point[] {
  return line.map((p, i) => {
    const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]]
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [p[0] - ((b[1] - a[1]) / run) * by, p[1] + ((b[0] - a[0]) / run) * by]
  })
}

/** What a layer of a map shows. */
export const featuresOn = (
  { id, alone }: Pick<PlanMap, 'id' | 'alone'>,
  { kinds, status, sort }: PlanMapLayer,
  features: readonly PlanFeature[],
) =>
  features.filter(
    (f) =>
      kinds.includes(f.kind) &&
      (!status || f.status === status) &&
      (!sort || f.sort === sort) &&
      (f.maps ? f.maps.includes(id) : !alone),
  )

/** The point of a line's end as an arrow, pointing on from it. */
function arrowOps(line: readonly Point[], end: 'start' | 'end', size: number, colour: string): DrawOp[] {
  const run = end === 'end' ? line : [...line].reverse()
  const tip = run.at(-1)!
  // The direction over a few points: the last piece of a line may be very short.
  const back = [...run].reverse().find(([x, y]) => Math.hypot(x - tip[0], y - tip[1]) > size) ?? run[0]
  const a = Math.atan2(tip[1] - back[1], tip[0] - back[0])
  const p = (along: number, side: number): Point => [
    tip[0] + along * Math.cos(a) - side * Math.sin(a),
    tip[1] + along * Math.sin(a) + side * Math.cos(a),
  ]
  return [area([[p(size * 0.8, 0), p(-size * 0.4, -size * 0.55), p(-size * 0.4, size * 0.55)]], colour)]
}

function dotOps([x, y]: Point, look: PlanLook, scale: number, bearing?: number): DrawOp[] {
  const { colour, size = 6, letter } = look
  const s = size * scale
  if (look.arrow && bearing !== undefined) {
    const a = (bearing * Math.PI) / 180
    const p = (ahead: number, right: number): Point => [
      x + s * (ahead * Math.sin(a) + right * Math.cos(a)),
      y - s * (ahead * Math.cos(a) - right * Math.sin(a)),
    ]
    return [area([[p(0.6, 0), p(-0.45, 0.45), p(-0.2, 0), p(-0.45, -0.45)]], colour)]
  }
  return [
    { op: 'circle', x, y, r: s / 2, fill: colour, stroke: { color: '#ffffff', width: Math.min(0.8, s * 0.12) } },
    ...(letter
      ? [text(x, y, letter, s * 0.62, { align: 'center', baseline: 'middle', style: 'bold', color: '#ffffff' })]
      : []),
  ]
}

function areaOps(rings: Point[][], look: PlanLook): DrawOp[] {
  const { colour, opacity = 1, edge, hatch, width = 0.6, dash } = look
  const ops: DrawOp[] = []
  if (opacity)
    ops.push({ op: 'path', parts: rings, closed: true, fill: colour, ...(opacity < 1 && { fillOpacity: opacity }) })
  if (hatch)
    ops.push(
      { op: 'clip', parts: rings },
      {
        op: 'path',
        parts: hatchLines(boxOf(rings.flat()), 45, 5),
        closed: false,
        stroke: { color: opacity ? '#2f3b38' : colour, width: 0.35 },
      },
      { op: 'restore' },
    )
  if (edge || hatch || !opacity)
    ops.push({
      op: 'path',
      parts: rings,
      closed: true,
      stroke: { color: edge ?? colour, width, dash, cap: dash?.[0] === 0 ? 'round' : 'butt', join: 'round' },
    })
  return ops
}

const strokeOf = ({ colour, width = 1, dash }: PlanLook, scale: number) => ({
  color: colour,
  width: width * scale,
  dash: dash?.map((d) => d * scale),
  cap: !dash || dash[0] === 0 ? ('round' as const) : ('butt' as const),
  join: 'round' as const,
})

/** A row of the legend, drawn as it is on the map. */
function keyOf({ label, look }: PlanMapLayer, shape: 'point' | 'line' | 'area' | 'circle'): Key {
  if (shape === 'area')
    return {
      label,
      draw: (x, y) =>
        areaOps(
          [
            [
              [x, y - 4],
              [x + 12, y - 4],
              [x + 12, y + 4],
              [x, y + 4],
            ],
          ],
          look,
        ),
    }
  if (shape === 'line')
    return {
      label,
      draw: (x, y) => [
        {
          op: 'path',
          parts: [
            [
              [x, y],
              [x + 12, y],
            ],
          ],
          closed: false,
          stroke: strokeOf({ ...look, width: Math.min(look.width ?? 1, 4) }, 1),
        },
      ],
    }
  if (shape === 'circle') return { label, draw: (x, y) => areaOps([ring([x + 6, y], 4.5, 24)], look) }
  return { label, draw: (x, y) => dotOps([x + 6, y], { ...look, size: Math.min(look.size ?? 6, 9) }, 1, 0) }
}

type Place = (at: readonly [number, number]) => Point
const roads = (lines: CityBase['main'], place: Place, color: string, width: number): DrawOp => ({
  op: 'path',
  parts: lines.map((line) => line.map(place)),
  closed: false,
  stroke: { color, width, cap: 'round', join: 'round' },
})
const cityOps = ({ main, streets, water }: CityBase, place: Place): DrawOp[] => [
  ...water.map((rings) =>
    area(
      rings.map((ring) => ring.map(place)),
      '#cfe3ec',
    ),
  ),
  roads(streets, place, '#d9dbda', 0.45),
  roads(main, place, '#a9adab', 1.1),
]

export function planPage(
  map: PlanMap,
  plan: CampusPlan,
  site: CampusSite,
  options: PageOptions & { city?: CityBase },
): PlanPage {
  const onCampus = map.base === 'campus' || map.base === 'future'
  /** Metres east and south, as the page runs. */
  const ground = (place: readonly [number, number]): Point => {
    if (map.base === 'province') return albers(place)
    const [east, north] = mapToSite(site, [...place])
    return [east, -north]
  }
  const layers = map.layers.map((layer) => ({ layer, features: featuresOn(map, layer, plan.features) }))
  const shown = layers.filter(({ features }) => features.length)

  const keys: Key[] = []
  if (map.buildings) {
    const used = new Set(site.buildings.map(({ id }) => plan.buildings[id]?.[map.buildings!]))
    for (const [value, { label, colour }] of Object.entries(buildingRows[map.buildings]))
      if (used.has(value as never)) keys.push({ label, draw: swatch(colour, WALL) })
  }
  for (const { layer, features } of shown) {
    if (layer.quiet) continue
    if (layer.numbered) {
      const rows = new Map(features.filter((f) => f.ref).map((f) => [f.ref!, f]))
      for (const [ref, { name }] of [...rows].sort(([a], [b]) => Number(a) - Number(b)))
        keys.push({
          label: name ?? '',
          draw: (x, y) => dotOps([x + 6, y], { ...layer.look, size: 11, letter: ref }, 1),
        })
    } else {
      const [first] = features
      keys.push(
        keyOf(
          layer,
          'line' in first.shape ? 'line' : 'area' in first.shape ? 'area' : first.radius ? 'circle' : 'point',
        ),
      )
    }
  }
  if (map.layers.some(({ kinds }) => kinds.includes('lawn')))
    keys.push({
      label: 'Edge of the forest',
      draw: (x, y) => [
        {
          op: 'path',
          parts: [
            [
              [x, y],
              [x + 12, y],
            ],
          ],
          closed: false,
          stroke: { color: WOODS, width: 1 },
        },
      ],
    })
  if (map.base === 'future') {
    if (!map.layers.some(({ kinds }) => kinds.includes('building')))
      keys.push({
        label: 'Proposed building',
        draw: (x, y) =>
          areaOps(
            [
              [
                [x, y - 4],
                [x + 12, y - 4],
                [x + 12, y + 4],
                [x, y + 4],
              ],
            ],
            proposedLook,
          ),
      })
  }

  const bounds = map.extent
    ? boxOf([ground([map.extent[0], map.extent[3]]), ground([map.extent[2], map.extent[1]])])
    : onCampus
      ? {
          x: CAMPUS_FRAME.west,
          y: -CAMPUS_FRAME.north,
          w: CAMPUS_FRAME.east - CAMPUS_FRAME.west,
          h: CAMPUS_FRAME.north - CAMPUS_FRAME.south,
        }
      : boxOf(shown.flatMap(({ features }) => features.flatMap(pointsOf)).map(ground))
  const view = fitWith(keys, bounds, options.paper)
  const { box, at } = view
  const place = (p: readonly [number, number]) => at(ground(p))
  const drawn = ([east, north]: Point) => at([east, -north])
  /** Lines and words suit letter paper at 1:5000, and are larger where the map is. */
  const size = onCampus ? Math.min(1.25, Math.max(0.8, view.perMetre / 0.56)) : 1
  const thin = (parts: readonly Point[][], color: string, width: number): DrawOp => ({
    op: 'path',
    parts: parts.map((part) => part.map(drawn)),
    closed: false,
    stroke: { color, width: width * size, cap: 'round', join: 'round' },
  })

  const draw = ({ layer, features }: (typeof shown)[number]): DrawOp[] => {
    const { look } = layer
    return features.flatMap((feature): DrawOp[] => {
      const { shape, radius, arrows } = feature
      if ('area' in shape)
        return areaOps(
          shape.area.map((r) => r.map(place)),
          look,
        )
      if ('line' in shape) {
        const { beside } = look
        const middle = shape.line.map(place)
        const line = beside ? moved(middle, beside * (look.width ?? 1) * size) : middle
        const ends = arrows === 'both' ? (['start', 'end'] as const) : arrows ? [arrows] : []
        return [
          { op: 'path', parts: [line], closed: false, stroke: strokeOf(look, size) },
          ...ends.flatMap((end) => arrowOps(line, end, (3 + (look.width ?? 1) * 1.2) * size, look.colour)),
        ]
      }
      const spot = place(shape.point)
      if (radius) return areaOps([ring(spot, radius * view.perMetre)], { ...look, width: (look.width ?? 0.6) * size })
      return dotOps(spot, layer.numbered ? { ...look, size: 11, letter: feature.ref } : look, size, feature.bearing)
    })
  }
  /** Boxes on the page that already hold a name or a point. */
  const taken = shown.flatMap(({ layer: { look }, features }) =>
    features.flatMap(({ shape, radius }) => {
      if (!('point' in shape) || radius) return []
      const [x, y] = place(shape.point)
      const r = ((look.size ?? 6) * size) / 2
      return [{ x: x - r, y: y - r, w: 2 * r, h: 2 * r }]
    }),
  )
  const written = shown.flatMap(({ layer, features }) =>
    (layer.named ? features : []).flatMap((feature, i): DrawOp[] => {
      const { name } = feature
      // A trail in several pieces has its name once.
      if (!name || features.findIndex((f) => f.name === name) < i) return []
      const pt = 7.5 * size
      const point = 'point' in feature.shape
      const spot = place('point' in feature.shape ? feature.shape.point : pointsOf(feature).at(-1)!)
      const gap = point ? ((layer.look.size ?? 6) / 2 + 3) * size : 5 * size
      const w = name.length * pt * 0.56
      // Beside it where there is room, else above or below.
      const spots = [
        [gap, 0],
        [-gap - w, 0],
        [-w / 2, -gap - pt / 2],
        [-w / 2, gap + pt / 2],
        [gap, -pt * 0.8],
        [gap, pt * 0.8],
      ].map(([dx, dy]) => ({ x: spot[0] + dx, y: spot[1] + dy - pt / 2, w, h: pt }))
      const free = spots.find(
        (s) =>
          s.x > box.x &&
          s.x + w < box.x + box.w &&
          s.y > box.y &&
          s.y + pt < box.y + box.h &&
          !taken.some((t) => s.x < t.x + t.w && t.x < s.x + w && s.y < t.y + t.h && t.y < s.y + pt),
      )
      const { x, y } = free ?? spots[0]
      taken.push({ x, y, w, h: pt })
      return [
        text(x, y + pt / 2, name, pt, {
          baseline: 'middle',
          style: 'bold',
          halo: { color: '#ffffff', width: 1.6 * size },
        }),
      ]
    }),
  )

  const colourOf = (id: string) => {
    const facts = map.buildings && plan.buildings[id]?.[map.buildings]
    return facts ? (buildingRows[map.buildings!] as Record<string, { colour: string }>)[facts].colour : BUILDING
  }
  const proposed = featuresOn(
    map,
    { label: '', kinds: ['building', 'building-expansion'], look: proposedLook },
    plan.features,
  )
  const own = map.layers.some(({ kinds }) => kinds.includes('building'))
  // Areas lie under the buildings, everything else over them.
  const flat = (entry: (typeof shown)[number]) =>
    'area' in entry.features[0].shape && !entry.layer.kinds.some((k) => k === 'building' || k === 'building-expansion')
  const campus: DrawOp[] = onCampus
    ? [
        ...shown.filter(flat).flatMap(draw),
        thin(site.woods, WOODS, 0.5),
        thin(site.edges, KERB, 0.4),
        ...site.lots.map((lot) => thin(lot.lines, STALL, 0.3)),
        ...site.buildings.flatMap(({ id, parts }) =>
          parts.map((rings) =>
            area(
              rings.map((r) => r.map(drawn)),
              colourOf(id),
              WALL,
              0.5 * size,
            ),
          ),
        ),
        ...(map.base === 'future' && !own
          ? proposed.flatMap((f) =>
              'area' in f.shape
                ? areaOps(
                    f.shape.area.map((r) => r.map(place)),
                    proposedLook,
                  )
                : [],
            )
          : []),
        ...shown.filter((entry) => !flat(entry)).flatMap(draw),
        ...site.buildings.flatMap(({ id, parts }) => {
          const rows = unnumbered[id]
          if (!rows) return []
          const { x, y, w, h } = boxOf(parts.flat(2).map(drawn))
          return rows.map((row, i) =>
            text(x + w / 2, y + h / 2 + (i - (rows.length - 1) / 2) * 6 * size, row, 5.6 * size, {
              align: 'center',
              baseline: 'middle',
              color: INK,
              halo: { color: '#ffffff', width: 1.4 * size },
            }),
          )
        }),
        ...site.labels
          .filter(({ tone }) => tone === 'number')
          .map(({ rows, at: spot }) =>
            text(...drawn(spot), rows[0], 8 * size, {
              align: 'center',
              baseline: 'middle',
              style: 'bold',
              color: INK,
              halo: { color: '#ffffff', width: 1.4 * size },
            }),
          ),
      ]
    : [
        ...(map.base === 'city' && options.city ? cityOps(options.city, place) : []),
        ...shown.flatMap(draw),
        // The larger roads again, faint, so the areas can be told apart by them.
        ...(map.base === 'city' && options.city && shown.some(flat)
          ? [roads(options.city.main, place, '#ffffff', 0.7)]
          : []),
      ]

  const frame: Point[] = [
    [box.x, box.y],
    [box.x + box.w, box.y],
    [box.x + box.w, box.y + box.h],
    [box.x, box.y + box.h],
  ]
  return {
    width: view.width,
    height: view.height,
    title: map.title,
    ops: [
      { op: 'rect', x: 0, y: 0, w: view.width, h: view.height, fill: '#ffffff' },
      { op: 'clip', parts: [frame] },
      ...campus,
      ...written,
      { op: 'restore' },
      ...surround(
        view,
        {
          title: map.title,
          subtitle:
            map.base === 'province'
              ? 'University of Northern British Columbia'
              : map.base === 'city'
                ? 'Prince George, British Columbia'
                : CAMPUS + (map.base === 'future' ? ', as the 2040 plan proposes it' : ''),
          north: 0,
          keys,
          notice:
            (map.base === 'city' && options.city ? CITY : '') +
            (map.base === 'future' ? PROPOSED : '') +
            (map.notice ?? PLAN_MAP_NOTICE),
        },
        options,
      ),
    ],
  }
}
