/**
 * BC Timber Sales' fire hazard form for the slash a cut leaves, as far as it can be scored before anyone
 * is on the ground: the values nearby, the ignition risk its guide gives each operating area, and
 * the block's size, slope and aspect. Fuel, access and what lies along the edge are scored on site, so
 * each part comes out as a range, and the form says how much fuel would call for the slash to be dealt with.
 *
 * Points, bands and the decision tables are the guide's (`ignition.json` names it). DOM- and network-free.
 */
import ignition from './ignition.json'

export const HAZARD_GUIDE = ignition.url
export const LEVELS = ['Low', 'Moderate', 'High', 'Extreme'] as const
export type Level = (typeof LEVELS)[number]
export const ASPECTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const
export type Aspect = (typeof ASPECTS)[number] | 'level' | 'mixed'

/** What was measured from the maps. A distance is null where there is nothing within `FAR_M`, and absent when it could not be read. */
export interface HazardFacts {
  /** Hectares of the block by the province's post-harvest hazard rating. */
  risk?: { rating: string; ha: number }[]
  community?: number | null
  hydro?: number | null
  watershed?: number | null
  /** Mean slope of the steepest third, in percent, and the way the block faces. */
  slope?: number
  aspect?: Aspect
}
/** The guide's furthest distance band. */
export const FAR_M = 5000

export interface FormRow {
  label: string
  /** What was found. Absent where it has to be scored by a person. */
  value?: string
  points?: number
  /** The least and most points the row can take. */
  range: readonly [number, number]
  /** Who scores a row left blank. */
  by?: 'on site' | 'the planner'
}
export interface FormPart {
  title: string
  rows: FormRow[]
  /** The part's level at the least and the most its open rows allow. */
  least: Level
  most: Level
}
export interface HazardForm {
  consequence: FormPart
  spread: FormPart
  fuel: FormPart
  /** The fuel level from which slash has to be dealt with, where the open rows score least and most. Null when none would. */
  abateFrom: { least: Level | null; most: Level | null }
}

const key = (name: string) =>
  name
    .replace(/ł/g, 'l')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
const CODES: Record<string, Level> = { L: 'Low', M: 'Moderate', H: 'High', E: 'Extreme' }
/** The guide's ignition risk for an operating area, or nothing where it lists no area of that name. */
export function ignitionOf(office?: string, area?: string): { human: Level; lightning: Level } | undefined {
  if (!office || !area) return
  const business = key(office.replace(/\s*(?:BC )?Timber Sales.*$/i, ''))
  const areas = Object.entries(ignition.ratings).find(([name]) => key(name) === business)?.[1] as
    | Record<string, string>
    | undefined
  const code = Object.entries(areas ?? {}).find(([name]) => key(name) === key(area))?.[1]
  return code ? { human: CODES[code[0]], lightning: CODES[code[1]] } : undefined
}

/** Points by band, where a figure below a limit takes the points beside it. */
const banded = (value: number, bands: readonly (readonly [number, number])[], beyond: number) =>
  bands.find(([limit]) => value < limit)?.[1] ?? beyond
const metres = (m: number) =>
  m < 1000
    ? `${Math.max(0, Math.round(m / 50) * 50)} m`
    : `${(m / 1000).toLocaleString('en-CA', { maximumFractionDigits: 1 })} km`
function away(
  label: string,
  m: number | null | undefined,
  [near, mid, far, none]: readonly [number, number, number, number],
) {
  const range = [none, near] as const
  if (m === undefined) return { label, range, by: 'the planner' as const }
  if (m === null) return { label, range, value: 'none within 5 km', points: none }
  return {
    label,
    range,
    value: m <= 0 ? 'on the block' : `about ${metres(m)} away`,
    points: banded(
      m,
      [
        [500, near],
        [1000, mid],
        [5000.5, far],
      ],
      none,
    ),
  }
}
const byLevel = (label: string, level: Level | undefined, points: readonly number[]): FormRow => ({
  label,
  range: [points[0], points[3]],
  ...(level ? { value: level.toLowerCase(), points: points[LEVELS.indexOf(level)] } : { by: 'the planner' as const }),
})
const FACES: Record<Aspect, number> = { N: 1, NE: 1, NW: 2, E: 2, W: 3, SE: 3, level: 3, mixed: 3, S: 4, SW: 4 }
const FACING: Record<Aspect, string> = {
  N: 'north',
  NE: 'northeast',
  E: 'east',
  SE: 'southeast',
  S: 'south',
  SW: 'southwest',
  W: 'west',
  NW: 'northwest',
  level: 'level',
  mixed: 'more than one way',
}

/** The level of a total, by where the next one starts. */
const levelAt = (total: number, starts: readonly [number, number, number]) =>
  LEVELS[starts.filter((s) => total >= s).length]
function partOf(title: string, rows: FormRow[], starts: readonly [number, number, number]): FormPart {
  const sum = (i: 0 | 1) => rows.reduce((n, r) => n + (r.points ?? r.range[i]), 0)
  return { title, rows, least: levelAt(sum(0), starts), most: levelAt(sum(1), starts) }
}

/** From which fuel level the guide asks for slash to be dealt with, by consequence and then by ignition and spread. */
const FROM: Record<Level, readonly (Level | null)[]> = {
  Low: [null, 'High', 'High', 'Moderate'],
  Moderate: ['High', 'High', 'Moderate', 'Low'],
  High: ['High', 'Moderate', 'Low', 'Low'],
  Extreme: ['Moderate', 'Low', 'Low', 'Low'],
}

export function hazardForm(
  facts: HazardFacts,
  hectares: number,
  place: { office?: string; operatingArea?: string } = {},
): HazardForm {
  const risk = ignitionOf(place.office, place.operatingArea)
  const onSite = (label: string, least: number, most: number): FormRow => ({
    label,
    range: [least, most],
    by: 'on site',
  })
  const consequence = partOf(
    'What a fire could reach',
    [
      away('Communities', facts.community, [13, 8, 4, 1]),
      away('Transmission lines', facts.hydro, [9, 6, 3, 1]),
      away('Community watersheds', facts.watershed, [7, 4, 2, 1]),
      { label: 'Other values you name', range: [0, 7], by: 'the planner' },
    ],
    [7, 16, 23],
  )
  const spread = partOf(
    'How it could start and spread',
    [
      byLevel('Lightning', risk?.lightning, [1, 3, 5, 7]),
      byLevel('People', risk?.human, [0.5, 1.5, 2.5, 3.5]),
      onSite('Access', 0.5, 3.5),
      {
        label: 'Size of the block',
        range: [1, 7],
        value: hectares.toLocaleString('en-CA', { maximumFractionDigits: 1 }) + ' ha',
        points: banded(
          hectares,
          [
            [20, 1],
            [40.5, 3],
            [60.5, 5],
          ],
          7,
        ),
      },
      facts.aspect
        ? { label: 'Way it faces', range: [1, 4], value: FACING[facts.aspect], points: FACES[facts.aspect] }
        : onSite('Way it faces', 1, 4),
      facts.slope === undefined
        ? onSite('Slope of the steepest third', 1, 4)
        : {
            label: 'Slope of the steepest third',
            range: [1, 4],
            value: Math.round(facts.slope) + '%',
            points: banded(
              facts.slope,
              [
                [20, 1],
                [35.5, 2],
                [45.5, 3],
              ],
              4,
            ),
          },
      onSite('Place on the hillside', 1, 4),
      onSite('Slash or dead timber along the edge', 0, 6),
      onSite('Fine fuel within 30 m of the edge', 0, 3),
    ],
    [14, 26, 32.5],
  )
  const fuel = partOf(
    'The slash itself',
    [
      onSite('Depth', 1, 7),
      onSite('Cover of fine fuel', 1, 10),
      onSite('Cover of all woody fuel', 1, 7),
      onSite('How far off the ground it lies', 1, 7),
      onSite('Dry grass and shrubs', 0, 5),
      onSite('Share of cedar in the fine fuel', 0, 8),
    ],
    [9, 16, 24],
  )
  const from = (c: Level, s: Level) => FROM[c][LEVELS.indexOf(s)]
  return {
    consequence,
    spread,
    fuel,
    abateFrom: { least: from(consequence.least, spread.least), most: from(consequence.most, spread.most) },
  }
}
/** "Moderate", or "Low to high" where the open rows leave it between. */
export const levelText = ({ least, most }: Pick<FormPart, 'least' | 'most'>) =>
  least === most ? least : `${least} to ${most.toLowerCase()}`
/** What the form asks for so far, in one sentence. */
export function abateText({ abateFrom: { least, most } }: HazardForm) {
  const at = (level: Level | null) =>
    level === 'Low'
      ? 'whatever its fuel rating'
      : level
        ? `from ${level === 'Extreme' ? 'an' : 'a'} ${level.toLowerCase()} fuel rating`
        : 'not at all'
  if (most === null) return 'BC Timber Sales’ form does not ask for the slash to be dealt with.'
  return (
    `BC Timber Sales’ form asks for the slash to be dealt with ${at(most)}` +
    (least === most ? '.' : ` or ${at(least)}, depending on the rows still open.`)
  )
}

/** Months a licence holder has to deal with slash, from the day logging starts (Wildfire Regulation, s. 12.1). */
export const ABATE_MONTHS = { near: 24, far: 30 }
