import { overlaps, uncovered, type Span } from './intervals'
import type { HoleData, Site } from './sites'

/** Something about a hole's record a reader should know before trusting the picture. */
export interface Finding {
  /** A `warning` may be an error in the record; a `note` is a limit of what is drawn. */
  level: 'warning' | 'note'
  /** A few words, for the folded list. */
  title: string
  text: string
  /** Where to look, in metres down the hole. */
  depth?: number
}

/** A shorter unlogged stretch is rounding or lost core, not a missing page. */
const LOG_GAP_M = 0.5
/** Deeper than the hole by more than this is not rounding between feet and metres. */
const PAST_END_M = 0.5

const metres = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })
const total = (spans: readonly Span[]) => spans.reduce((sum, { from, to }) => sum + to - from, 0)

/** Holes drilled the same way from the same point: usually one hole filed twice. */
function sameHole(site: Site, sites: readonly Site[]): Site | undefined {
  return sites.find(
    (other) =>
      other.view === 'holes' &&
      other.id !== site.id &&
      other.lon === site.lon &&
      other.lat === site.lat &&
      other.length === site.length &&
      other.azimuth === site.azimuth &&
      other.dip === site.dip,
  )
}

/** How far a recorded elevation may be from the ground: maps and surveys rarely differ by more. */
const OFF_GROUND_M = 30

/** What is known of the way a hole runs. All are drawn straight: `sure` is false where that is a guess. */
export function directionOf({ azimuth, dip, localAzimuth, bends }: Site): { sure: boolean; text: string } {
  if (dip === null) return { sure: false, text: 'Not recorded, so drawn straight down' }
  if (azimuth === null && dip > -90) return { sure: false, text: 'No compass direction, so drawn pointing north' }
  if (localAzimuth && dip > -90) return { sure: false, text: 'Measured from a local grid, not from north' }
  if (bends) return { sure: false, text: 'Recorded at the start only. Readings at depth were left out' }
  return { sure: true, text: 'Recorded at the start of the hole' }
}

export function checkHole(
  site: Site,
  { log, assays }: HoleData,
  sites: readonly Site[],
  /** Metres its recorded elevation is above the ground, once the ground is known. */
  aboveGround: number | null = null,
): Finding[] {
  const found: Finding[] = []
  const add = (level: Finding['level'], title: string, text: string, depth?: number) =>
    found.push({ level, title, text, depth })

  if (!site.length) add('warning', 'no length', 'The hole’s length is not recorded. It is drawn to its deepest entry.')
  else
    for (const [name, spans] of [
      ['geology log', log],
      ['assays', assays],
    ] as const) {
      const deepest = spans.reduce((most, { to }) => Math.max(most, to), 0)
      if (deepest > site.length + PAST_END_M)
        add(
          'warning',
          `${name} past the end`,
          `The ${name} ${name === 'assays' ? 'reach' : 'reaches'} ${metres.format(deepest)} m, but the hole is recorded as ${metres.format(site.length)} m long.`,
          site.length,
        )
    }

  const doubled = overlaps(log)
  if (doubled.length)
    add(
      'warning',
      'geology overlaps',
      `Two rock types are recorded for the same depth over ${metres.format(total(doubled))} m.`,
      doubled[0].from,
    )
  const skipped = log.length
    ? uncovered(log, Math.max(...log.map(({ to }) => to)), LOG_GAP_M).filter(({ from }) => from > 0)
    : []
  if (skipped.length)
    add('warning', 'gaps in the geology', `The geology log skips ${metres.format(total(skipped))} m.`, skipped[0].from)
  const twice = overlaps(assays)
  if (twice.length)
    add(
      'warning',
      'assays overlap',
      `Samples cover the same depth more than once over ${metres.format(total(twice))} m. Averages use the shorter sample.`,
      twice[0].from,
    )

  if (site.dip === null)
    add('warning', 'no direction', 'The hole’s direction is not recorded. It is drawn straight down.')
  else {
    if (site.azimuth === null && site.dip > -90)
      add('warning', 'no azimuth', 'The hole’s compass direction is not recorded. It is drawn pointing north.')
    if (site.dip >= 0 && !site.underground)
      add(
        'warning',
        'does not point down',
        `The hole is recorded as ${site.dip > 0 ? 'pointing up' : 'level'}, but not as starting underground.`,
      )
  }
  if (site.localAzimuth && site.dip !== -90)
    add(
      'warning',
      'local compass direction',
      'The direction was measured from a local grid, not from north, so the hole may be drawn turned.',
    )
  if (site.elevation === null)
    add('warning', 'no elevation', 'The ground elevation is not recorded, so the hole’s height in 3D is an estimate.')
  else if (aboveGround !== null && !site.underground && Math.abs(aboveGround) > OFF_GROUND_M)
    add(
      'warning',
      'off the ground',
      `The recorded elevation is ${metres.format(Math.abs(aboveGround))} m ${aboveGround > 0 ? 'above' : 'below'} the ground on the elevation map. The elevation or the location may be wrong.`,
    )
  const twin = sameHole(site, sites)
  if (twin)
    add(
      'warning',
      'possible duplicate',
      `${twin.name} in report ${twin.report} has the same position, direction and length.`,
    )
  if (site.underground) add('note', 'starts underground', 'This hole starts underground, not at the surface.')
  if (site.bends)
    add(
      'note',
      'drawn straight',
      'The report measured this hole’s direction at depth, but the database leaves those readings out. The real hole may bend.',
    )
  return found
}
