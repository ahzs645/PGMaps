/** Four made-up hazards for a line, so every kind of alarm can be tried where nothing is on record. */
import { valueAt, type WatchSample } from '@pgmaps/geo-toolkit/calculations/watch'
import { circleRing } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { fireActions, riverActions, slopeActions, vegetationActions } from './actions'
import { crossingWords, ensemble, type Run } from './build'
import {
  formatReading,
  type Intervention,
  type Point,
  type TwinCondition,
  type TwinSite,
  type TwinSupports,
} from './model'
import type { Variant } from './models'
import { sources } from './sources'

type Kind = 'fire' | 'clearance' | 'slope' | 'river'
interface Hazard {
  kind: Kind
  name: string
  place: string
  /** One-based spans it threatens, where it threatens any. */
  spans?: [first: number, last: number]
  point: Point
  unit: string
  digits: number
  readingOf: string
  /** One reading every three hours of a day that starts six hours before now. */
  samples: number[]
  rule: TwinCondition['rule']
  about: string
  impact: TwinCondition['impact']
  drivers: TwinCondition['drivers']
  consequence: number
}
const before = 6

const common = {
  clearance: {
    kind: 'clearance',
    name: 'Trees in the wind',
    unit: 'm',
    digits: 1,
    readingOf: 'clearance lost to sway and growth',
    samples: [1.1, 1.3, 1.7, 2.3, 2.1, 2.9, 3.2, 2.2, 1.9],
    rule: { direction: 'above', high: 3, medium: 1.5 },
    impact: { title: 'Branches reach for the wires', text: 'A crown that sways into the clearance can trip the line.' },
    drivers: [
      { label: 'Wind', share: 65, now: 'rising through the afternoon' },
      { label: 'Growth since the last trim', share: 35, now: 'assumed' },
    ],
    consequence: 0.5,
  },
  slope: {
    kind: 'slope',
    name: 'Slope movement',
    unit: 'mm',
    digits: 0,
    readingOf: 'moved since the last survey',
    samples: [3, 6, 8, 11, 12, 14, 15, 18, 19],
    rule: { direction: 'above', high: 16, medium: 8 },
    about:
      'The slope above the access road has crept since the last survey. The outer shoulder is the part most likely to go first.',
    impact: {
      title: 'The road is the only way in',
      text: 'If the shoulder goes, crews reach the line on foot or by air.',
    },
    drivers: [
      { label: 'Water in the ground', share: 60, now: 'assumed high' },
      { label: 'Loaded shoulder', share: 40, now: 'assumed' },
    ],
    consequence: 0.4,
  },
  river: {
    kind: 'river',
    name: 'Rising water',
    unit: 'm',
    digits: 1,
    readingOf: 'river level',
    samples: [3.2, 3.1, 3.3, 3.5, 3.8, 4.1, 4.4, 4.3, 4.1],
    rule: { direction: 'above', high: 4.7, medium: 4 },
    impact: { title: 'Water round a footing', text: 'The low approach floods first, then the ground at the tower.' },
    drivers: [
      { label: 'Rain upstream', share: 80, now: 'assumed' },
      { label: 'Snow melt', share: 20, now: 'assumed' },
    ],
    consequence: 0.45,
  },
} satisfies Partial<Record<Kind, Partial<Hazard>>>

/** Prince George: the fire is read as its distance to the line. */
export const princeGeorge: Hazard[] = [
  {
    kind: 'fire',
    name: 'Wildfire',
    place: 'South ridge, spans 6 to 10',
    spans: [6, 10],
    point: [-122.869768, 53.7925837],
    unit: 'km',
    digits: 1,
    readingOf: 'front to the line',
    samples: [2.2, 1.8, 1.4, 0.9, 0.5, 0, 0, 0, 0],
    rule: { direction: 'below', high: 1, medium: 1.8 },
    about: 'A made-up fire on the ridge south of the line moves north towards spans 6 to 10.',
    impact: { title: 'Five spans in its way', text: 'Smoke alone can flash the wires over before the flames arrive.' },
    drivers: [
      { label: 'Wind towards the line', share: 60, now: 'assumed' },
      { label: 'Dry forest on the ridge', share: 40, now: 'assumed' },
    ],
    consequence: 0.7,
  },
  {
    ...common.clearance,
    place: 'East approach, spans 1 to 3',
    spans: [1, 3],
    point: [-122.8337896, 53.79258],
    about: 'A made-up loss of clearance that follows the wind. The measured clearance is a condition of its own.',
  } as Hazard,
  { ...common.slope, place: 'North slope', point: [-122.889, 53.826] } as Hazard,
  {
    ...common.river,
    place: 'West bend, T-15',
    point: [-122.898, 53.799],
    about: 'Made-up high water reaches the low ground at the west bend.',
  } as Hazard,
]
/** McBride: the fire is read as the ground it has burnt. */
export const mcbride: Hazard[] = [
  {
    kind: 'fire',
    name: 'Wildfire',
    place: 'West ridge, spans 45 to 50',
    spans: [45, 50],
    point: [-120.304, 53.332],
    unit: 'ha',
    digits: 0,
    readingOf: 'burnt so far',
    samples: [8, 12, 18, 34, 51, 76, 93, 98, 102],
    rule: { direction: 'above', high: 30, medium: 12 },
    about:
      'A made-up fire on the wooded ridge spreads towards the line. Afternoon wind could push smoke over the road.',
    impact: {
      title: 'Six spans below the ridge',
      text: 'The access road runs through the smoke, so crews go in early or not at all.',
    },
    drivers: [
      { label: 'Afternoon wind', share: 55, now: 'assumed' },
      { label: 'Dry forest', share: 45, now: 'assumed' },
    ],
    consequence: 0.65,
  },
  {
    ...common.clearance,
    place: 'McBride south, spans 76 to 81',
    spans: [76, 81],
    point: [-120.154, 53.302],
    about: 'Made-up tree crowns move into the clearance along the south approach as the wind gets up.',
  } as Hazard,
  { ...common.slope, place: 'North slope, access road', point: [-120.157, 53.358] } as Hazard,
  {
    ...common.river,
    place: 'Fraser crossing, T-38',
    point: [-120.311, 53.38],
    about: 'Made-up high water on the Fraser reaches the low approach to the crossing tower.',
  } as Hazard,
]

/** How an event or work changes the pace of each hazard while it acts, and for how many hours. */
const pace: Record<Kind, Partial<Record<Intervention['kind'], [factor: number, hours: number]>>> = {
  fire: { rain: [0.2, 24], wind: [1.8, 8], firebreak: [0.25, 1e4] },
  clearance: { wind: [1.8, 8] },
  slope: { rain: [1.8, 24], ground: [1.6, 1e4], quake: [6, 1], drainage: [0.35, 1e4] },
  river: { rain: [2.2, 18], flood: [3, 8] },
}

function run(hazard: Hazard, end: number, items: readonly Intervention[], variant: Variant): WatchSample[] {
  const known = hazard.samples.map((value, i): WatchSample => [i * 3 - before, value])
  const out: WatchSample[] = [[-24, hazard.samples[0]]]
  let value = valueAt(known, -before)
  for (let time = -before; time <= end; time += 0.5) {
    const factor = items.reduce((product, item) => {
      const [size, hours] = pace[hazard.kind][item.kind] ?? [1, 0]
      return time > item.at && time <= item.at + hours ? product * size : product
    }, 1)
    if (time > -before) {
      const step = valueAt(known, time) - valueAt(known, time - 0.5)
      // Rain, wind and works act on what drives the hazard, so they speed up or hold back its rise, not its fall.
      const worse = hazard.rule.direction === 'above' ? step > 0 : step < 0
      value += step * (time > 0 && worse ? factor * variant.rate : 1)
      if (hazard.kind === 'clearance' && items.some((item) => item.kind === 'trim' && time >= item.at + 6)) value = 0
      value = Math.max(0, value)
    }
    out.push([time, value])
  }
  return out
}

export function scenarioConditions(
  site: TwinSite['id'],
  asset: string,
  line: string,
  supports: TwinSupports,
  hazards: readonly Hazard[],
  end: number,
): TwinCondition[] {
  return hazards.map((hazard): TwinCondition => {
    const simulate = (items: readonly Intervention[]): Run => ensemble((variant) => run(hazard, end, items, variant))
    const { series, members } = simulate([])
    const { kind, rule, unit, digits, place, spans } = hazard
    const when = crossingWords({ series, rule })
    const now = valueAt(series, 0)
    const reading = `${formatReading(hazard, now)} ${hazard.readingOf}`
    const facts = { asset: line, place, reading, when, checks: [`Simulated: ${reading}`, `Outlook: threshold ${when}`] }
    const actions = { fire: fireActions, clearance: vegetationActions, slope: slopeActions, river: riverActions }[kind]
    return {
      id: `${kind}-${site}`,
      site,
      asset,
      kind,
      name: hazard.name,
      place,
      point: hazard.point,
      stretch: spans && [supports.route[spans[0] - 1].metres, supports.route[spans[1]].metres],
      unit,
      digits,
      readingOf: hazard.readingOf,
      metric: `simulated_${kind}`,
      rule,
      thresholdLabel: `High risk at ${formatReading(hazard, rule.high)}`,
      provenance: 'Simulated',
      series,
      members,
      confidence: 1,
      consequence: hazard.consequence,
      about: hazard.about,
      impact: hazard.impact,
      drivers: hazard.drivers,
      recommendation: {
        Operations: `Treat this as a drill. The threshold is ${when}.`,
        Geohazards: 'Plan the survey you would send if this were real.',
        'Land and legal': 'Check who would have to be told, and how soon.',
      },
      sources: [sources.osm],
      actions: actions(facts),
      simulate,
    }
  })
}

/** The ground a made-up fire covers: a ragged ring of the right area, or with its edge at the right distance. */
export function scenarioFire(condition: TwinCondition): NonNullable<TwinSite['fire']> {
  return {
    pointsAt: () => [],
    outlineAt(time, items = []) {
      const value = valueAt(items.length ? condition.simulate(items).series : condition.series, time)
      const distance = condition.unit === 'km'
      const radius = distance ? 330 + (2.2 - value) * 230 : Math.sqrt((value * 10_000) / Math.PI)
      const ring = circleRing(condition.point, 1, 56).map((_, i): Point => {
        const angle = (i / 56) * 2 * Math.PI
        const reach =
          radius * (1 + 0.13 * Math.cos(5 * angle) + 0.09 * Math.sin(13 * angle) + 0.2 * Math.sin(3 * angle))
        const [east, north] = [
          reach * 1.35 * Math.cos(angle),
          reach * (0.72 * Math.sin(angle) - 0.27 * Math.cos(angle)),
        ]
        const [lng, lat] = condition.point
        return [lng + east / (111_195 * Math.cos((lat * Math.PI) / 180)), lat + north / 111_195]
      })
      if (distance) {
        // The point is on the line: hold the northern edge the given distance south of it.
        const top = ring.reduce((a, b) => (b[1] > a[1] ? b : a))
        const [dx, dy] = [condition.point[0] - top[0], condition.point[1] - value / 111.195 - top[1]]
        for (const point of ring) {
          point[0] += dx
          point[1] += dy
        }
      }
      ring[ring.length - 1] = [...ring[0]]
      return ring
    },
    danger: [],
    passes: [],
  }
}
