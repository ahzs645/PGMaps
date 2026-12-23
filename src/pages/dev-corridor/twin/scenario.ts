/** Four made-up hazards for a line, so every kind of alarm can be tried where nothing is on record. */
import { valueAt, type WatchSample } from '@pgmaps/geo-toolkit/calculations/watch'
import { circleRing, lineLength, stationAlong } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { closeTreeActions, fireActions, riverActions, slopeActions } from './actions'
import { crossingWords, ensemble, spreadShares, type Run } from './build'
import {
  formatReading,
  type Intervention,
  type Point,
  type TwinCondition,
  type TwinSite,
  type TwinSupports,
} from './model'
import { TRIM_HOURS, type Variant } from './models'
import { sources } from './sources'

type Kind = 'fire' | 'clearance' | 'slope' | 'river'
interface Hazard {
  kind: Kind
  name: string
  place: string
  /** One-based spans it threatens, where it threatens any. */
  spans?: [first: number, last: number]
  /** Left out, it is the middle of its spans. */
  point?: Point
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
  threshold?: string
  clues?: string[]
}
const before = 6

const common = {
  clearance: {
    kind: 'clearance',
    name: 'Trees at the wire',
    unit: 'm',
    digits: 1,
    readingOf: 'branches to the wire',
    samples: [1.3, 1.2, 1.1, 1, 0.8, 0.5, 0.2, 0.4, 0.7],
    rule: { direction: 'below', high: 3, medium: 5 },
    threshold: 'Least allowed, 3 m',
    impact: {
      title: 'A branch on the wire trips the line',
      text: 'And where the line switches itself back on, it can start a fire under the span.',
    },
    drivers: [
      { label: 'Growth since the last trim', share: 60, now: 'assumed' },
      { label: 'Wind', share: 40, now: 'rises for the next 12 h, assumed' },
    ],
    clues: [
      'Made-up trees stand inside the 3 m the line needs',
      'Made-up wind rises for the next 12 h and pushes the crowns nearer',
      'The line would switch itself back on after a trip',
    ],
    consequence: 0.75,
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
    place: 'West of the ridge, spans 12 and 13',
    spans: [12, 13],
    about:
      'Made-up trees have grown to within about a metre of the wire, days before a wind storm. No scan covers these spans; the measured clearance at spans 1 to 4 is a condition of its own.',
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
    about:
      'Made-up trees along the south approach have grown to within about a metre of the wire, and the wind is getting up.',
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
      if (hazard.kind === 'clearance' && items.some((item) => item.kind === 'trim' && time >= item.at + TRIM_HOURS))
        value = 5.4
      value = Math.max(0, value)
    }
    out.push([time, value])
  }
  return out
}

/** The middle of a run of spans, on the line. */
const middleOf = ({ route }: TwinSupports, [first, last]: [number, number]): Point => {
  const spans = route.slice(first - 1, last + 1).map(({ point }) => point)
  return stationAlong(spans, lineLength(spans) / 2).point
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
    const actions = { fire: fireActions, clearance: closeTreeActions, slope: slopeActions, river: riverActions }[kind]
    return {
      id: `${kind}-${site}`,
      site,
      asset,
      kind,
      name: hazard.name,
      place,
      point: hazard.point ?? middleOf(supports, spans!),
      stretch: spans && [supports.route[spans[0] - 1].metres, supports.route[spans[1]].metres],
      unit,
      digits,
      readingOf: hazard.readingOf,
      metric: `simulated_${kind}`,
      rule,
      thresholdLabel: hazard.threshold ?? `High risk at ${formatReading(hazard, rule.high)}`,
      clues: hazard.clues,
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
  const distance = condition.unit === 'km'
  const run = (items: readonly Intervention[]) => (items.length ? condition.simulate(items) : condition)
  const ringOf = (value: number): Point[] => {
    const radius = distance ? 330 + (2.2 - value) * 230 : Math.sqrt((value * 10_000) / Math.PI)
    const ring = circleRing(condition.point, 1, 56).map((_, i): Point => {
      const angle = (i / 56) * 2 * Math.PI
      const reach = radius * (1 + 0.13 * Math.cos(5 * angle) + 0.09 * Math.sin(13 * angle) + 0.2 * Math.sin(3 * angle))
      const [east, north] = [reach * 1.35 * Math.cos(angle), reach * (0.72 * Math.sin(angle) - 0.27 * Math.cos(angle))]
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
  }
  return {
    pointsAt: () => [],
    outlineAt: (time, items = []) => ringOf(valueAt(run(items).series, time)),
    spreadAt(time, hours, items = []) {
      const { members } = run(items)
      const worse = condition.rule.direction === 'above' ? -1 : 1
      const values = members.map((member) => valueAt(member, time + hours)).sort((a, b) => (a - b) * worse)
      return spreadShares.map((share) => ({
        share,
        ring: ringOf(values[Math.min(values.length - 1, Math.ceil(share * values.length) - 1)]),
      }))
    },
    danger: [],
    passes: [],
  }
}
