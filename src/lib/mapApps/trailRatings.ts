import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec'
import type { TrailDetails } from './trailDetails'

/**
 * Difficulty by several published systems, side by side. Each rates one thing from a trail's length,
 * ascent and descent; none knows the tread, exposure or season, so none is a technical rating.
 * The map colours lines with the same arithmetic on the renderer's side (`ratingExpression`).
 */
export type EstimateId = 'effort' | 'time' | 'clubs' | 'steep'
/** `source` is what the map's provider says, for example Trailforks' own colours. */
export type RatingId = 'source' | EstimateId
export type RatingLevel = { label: string; color: string }

// PGMaps' own colours, from easiest to hardest, shared by every system.
const [green, blue, amber, red, purple] = ['#15834F', '#2276CF', '#DA920D', '#D7492B', '#943D9F']

// The labels and thresholds follow Shenandoah National Park.
export const hikingScale: readonly RatingLevel[] = [
  { label: 'Easiest', color: green },
  { label: 'Moderate', color: blue },
  { label: 'Moderately strenuous', color: amber },
  { label: 'Strenuous', color: red },
  { label: 'Very strenuous', color: purple },
]

// Shenandoah NPS hiking estimate: sqrt(2 × ascent in feet × miles).
// Physical effort only. A net grade cannot recover total ascent on a rolling
// trail, and a relative trace has no vertical units. Never infer a bike rating.
// Square the score thresholds so the same comparison works directly on
// length × climb (m²) in each vector tile, without parsing the JSON profile.
export const hikingLimits = [50, 100, 150, 200].map((score) => (score ** 2 * 0.3048 * 1609.344) / 2)

/** The arithmetic a score may use, so numbers here and expressions on the map cannot drift apart. */
type Maths<T> = Record<'add' | 'times' | 'over' | 'max' | 'min', (a: T | number, b: T | number) => T>

/**
 * A limit that still belongs to the level below it: the next starts a hair (2 in 10 million) later, a step
 * that survives the single-precision numbers a phone's renderer may be handed.
 */
const through = (limit: number) => limit * (1 + 2e-7)

type Estimate = {
  id: EstimateId
  /** In the menu and over the key. */
  label: string
  /** Beside the value on a trail. */
  fact: string
  /** What it rates and what it leaves out, in one line. */
  note: string
  link: { title: string; url: string }
  suffix: string
  scale: readonly RatingLevel[]
  /** Where each level but the first begins. */
  limits: readonly number[]
  score<T>(maths: Maths<T>, metres: T, climb: T, descent: T): T
}

export const estimates: readonly Estimate[] = [
  {
    id: 'effort',
    label: 'Hiking effort',
    fact: 'Est. hiking effort',
    note: 'Distance and climb, by the Shenandoah National Park formula.',
    link: {
      title: 'Hiking effort method',
      url: 'https://www.nps.gov/shen/planyourvisit/how-to-determine-hiking-difficulty.htm',
    },
    suffix: ' (est. hike)',
    scale: hikingScale,
    // A score of exactly 200 is still Strenuous.
    limits: hikingLimits.map((at, i) => (i === 3 ? at + 0.5 : at)),
    score: (m, metres, climb) => m.times(metres, climb),
  },
  {
    // Hours at 4 km/h along, 400 m/h up and 600 m/h down: the longer of the two, plus half the other.
    // MIDE handbook, "Criterios MIDE para la cantidad de Esfuerzo", p. 11 (its speed for paths).
    id: 'time',
    label: 'Hiking time',
    fact: 'Est. hiking time',
    note: 'Walking time one way without stops, by the Spanish MIDE method.',
    link: { title: 'Hiking time method (MIDE)', url: 'https://www.adm-suances.es/sites/default/files/manualmide.pdf' },
    suffix: ' (est. time)',
    scale: [
      { label: 'Up to 1 h', color: green },
      { label: '1 to 3 h', color: blue },
      { label: '3 to 6 h', color: amber },
      { label: '6 to 10 h', color: red },
      { label: 'Over 10 h', color: purple },
    ],
    limits: [1, 3, 6, 10].map(through),
    score(m, metres, climb, descent) {
      const along = m.over(metres, 4000)
      const height = m.add(m.over(climb, 400), m.over(descent, 600))
      return m.add(m.max(along, height), m.over(m.min(along, height), 2))
    },
  },
  {
    // "Easy is <5 km and <100 m elevation, Medium is 5-15 km and <500 m elevation, Difficult is > 15 km
    // and > 500 m". Past either limit counts, or a short climb of 600 m would have no level. The score is
    // under 1 inside both easy limits, 1 between, and over 1 past a medium limit.
    id: 'clubs',
    label: 'BC mountain clubs',
    fact: 'BC mountain clubs',
    note: 'Easy under 5 km and 100 m up, medium to 15 km and 500 m.',
    link: { title: 'BC Trail Tracker (FMCBC)', url: 'https://mountainclubs.org/view-a-trail/' },
    suffix: ' (est.)',
    scale: [
      { label: 'Easy', color: green },
      { label: 'Medium', color: blue },
      { label: 'Difficult', color: red },
    ],
    limits: [1, through(1)],
    score(m, metres, climb) {
      const easy = m.min(1, m.max(m.over(metres, 5000), m.over(climb, 100)))
      return m.add(easy, m.max(0, m.add(m.max(m.over(metres, 15000), m.over(climb, 500)), -1)))
    },
  },
  {
    // The average-grade row of IMBA's trail difficulty table, 5, 10 and 15 %: gain over length. The uphill
    // direction counts, so a trail keeps its colour whichever way it was recorded.
    id: 'steep',
    label: 'Steepness',
    fact: 'Est. steepness',
    note: 'Average grade uphill, in the steps of the IMBA trail table. Short steep pitches do not show.',
    link: {
      title: 'IMBA trail difficulty table',
      url: 'https://venturacountytrails.org/TrailMaps/TrailSymbols.htm',
    },
    suffix: ' (est.)',
    scale: [
      { label: 'Gentle, to 5%', color: green },
      { label: 'Moderate, to 10%', color: blue },
      { label: 'Steep, to 15%', color: red },
      { label: 'Very steep', color: purple },
    ],
    limits: [5, 10, 15].map(through),
    score: (m, metres, climb, descent) => m.over(m.times(m.max(climb, descent), 100), metres),
  },
]
const byId = new Map(estimates.map((estimate) => [estimate.id as RatingId, estimate]))
export const sourceRating = {
  id: 'source',
  label: 'Source ratings',
  note: 'As given by the provider of the map.',
} as const
export const ratingLabel = (id: RatingId) => byId.get(id)?.label ?? sourceRating.label
export const ratingNote = (id: RatingId) => byId.get(id)?.note ?? sourceRating.note
export const estimateOf = (id: RatingId) => byId.get(id)

const numbers: Maths<number> = {
  add: (a, b) => a + b,
  times: (a, b) => a * b,
  over: (a, b) => a / b,
  max: Math.max,
  min: Math.min,
}

const levelOf = ({ scale, limits }: Estimate, score: number) => scale[limits.filter((limit) => score >= limit).length]

export type TrailNumbers = { metres: number; climb?: number; descent?: number }
const known = (n: number | undefined): n is number => n != null && Number.isFinite(n) && n >= 0

/** The level in one system; undefined for `source`, and when the numbers it needs are missing. */
export function rateTrail(id: RatingId, { metres, climb, descent }: TrailNumbers): RatingLevel | undefined {
  const estimate = byId.get(id)
  // Measured zero gain is different from missing gain.
  if (!estimate || !(metres > 0) || !Number.isFinite(metres) || !known(climb)) return
  if (!known(descent) && (id === 'time' || id === 'steep')) return
  return levelOf(estimate, estimate.score(numbers, metres, climb, descent ?? 0))
}

// Packaged vector tiles already store length × climb, including zero on level trails.
export function hikingProductRating(product: unknown) {
  if (typeof product === 'number' && known(product)) return levelOf(byId.get('effort')!, product)
}

export function trailNumbers(row: { lengthM: number; trail?: TrailDetails }): TrailNumbers | undefined {
  const { trail } = row
  if (trail && !trail.route)
    return { metres: trail.distance || row.lengthM, climb: trail.climb, descent: trail.descent }
}

/** One rendered feature, from the numbers in its packaged `trail` text, without parsing the profile. */
export function rateFeature(id: RatingId, properties: Record<string, unknown> | null) {
  if (id === 'effort') return hikingProductRating(properties?.hike_m2)
  const text = properties?.trail
  if (typeof text !== 'string' || text.includes('"route":')) return
  const read = (key: string) => {
    const found = text.match(new RegExp('"' + key + '": ?([0-9.eE+-]+)'))
    return found ? Number(found[1]) : undefined
  }
  return rateTrail(id, {
    metres: read('distance') || Number(properties?.length_m ?? 0),
    climb: read('climb'),
    descent: read('descent'),
  })
}

type Expression = ExpressionSpecification
const operator =
  (name: string) =>
  (a: Expression | number, b: Expression | number): Expression =>
    [name, a, b] as unknown as Expression
const expressions: Maths<Expression> = {
  add: operator('+'),
  times: operator('*'),
  over: operator('/'),
  max: operator('max'),
  min: operator('min'),
}

const text = ['to-string', ['get', 'trail']]
/** Low enough that a score with a missing number falls below every level. */
const missing = -1e12
/**
 * A number out of the tile's `trail` text: from its key to the next comma or the closing brace. A quote inside
 * a description is escaped there, so a key cannot be imitated.
 *
 * This runs for each trail of each tile, and the web renderer copies the whole text at every `slice`, and works
 * a `let` out again at every use. So a number takes one `slice`, and a score reads each number once or twice.
 */
function packaged(key: string, otherwise: number | Expression = missing): Expression {
  const mark = '"' + key + '":'
  const at = ['index-of', mark, text]
  const from = ['+', at, mark.length]
  const comma = ['index-of', ',', text, from]
  const end = ['case', ['<', ['index-of', ',', text, from], 0], ['index-of', '}', text, from], comma]
  return [
    'case',
    ['<', at, 0],
    otherwise,
    ['to-number', ['slice', text, from, end], otherwise],
  ] as unknown as Expression
}

/** Each trail's colour in one system, from its tile alone; `fallback` where there is nothing to rate. */
export function ratingExpression(id: EstimateId, fallback: string | Expression): Expression {
  const { scale, limits, score } = byId.get(id)!
  // `step` reads the score once.
  const steps = (value: unknown) =>
    [
      'step',
      value,
      fallback,
      0,
      scale[0].color,
      ...limits.flatMap((limit, i) => [limit, scale[i + 1].color]),
    ] as unknown
  if (id === 'effort') return steps(['number', ['get', 'hike_m2'], -1]) as Expression
  const climb = packaged('climb')
  const descent = packaged('descent')
  const metres = packaged('distance', ['to-number', ['get', 'length_m'], 0] as unknown as Expression)
  return [
    'case',
    [
      'any',
      // Only a trail with a climb carries the product; an older package has to be asked.
      ['all', ['!', ['has', 'hike_m2']], ['any', ['>=', ['index-of', '"route":', text], 0], ['<', climb, 0]]],
      // Hiking time goes negative without a descent, but the steeper direction would hide it.
      ...(id === 'steep' ? [['<', ['index-of', '"descent":', text], 0]] : []),
    ],
    fallback,
    steps(score(expressions, metres, climb, descent)),
  ] as unknown as Expression
}
