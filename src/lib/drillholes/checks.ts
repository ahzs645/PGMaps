import { frameOf, type HeightAt } from './geometry'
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

/** A hole moved by less than this looks the same in 3D. */
const SEEN_M = 5

const FEET_PER_METRE = 3.28084
/** Fewer holes than this could fit the ground by chance. */
const LEAST_FITTING = 3

/**
 * What a report's elevations would have to be multiplied by to meet the ground. Some were metres to begin
 * with and were turned from feet all the same, which leaves a third of them: known by every hole missing the
 * ground as recorded and meeting it when that is undone. Otherwise 1.
 */
export function elevationFactor(sites: readonly Site[], groundAt: HeightAt): number {
  const pairs = sites.flatMap(({ elevation, underground, lon, lat }) => {
    const ground = groundAt(lon, lat)
    return elevation === null || underground || ground === null ? [] : [{ elevation, ground }]
  })
  const undone = pairs.every(
    ({ elevation, ground }) =>
      Math.abs(elevation - ground) > OFF_GROUND_M && Math.abs(elevation * FEET_PER_METRE - ground) <= OFF_GROUND_M,
  )
  return undone && pairs.length >= LEAST_FITTING ? FEET_PER_METRE : 1
}

/** What the ground says of a report's recorded elevations, once it is known. */
export interface Footing {
  /** Metres the whole report's elevations are above the elevation map. */
  shift: number
  /** From `elevationFactor`: anything but 1 is a mistake to warn of. The recorded elevations are not changed. */
  factor: number
  /** Metres the ground varies by under holes that all have the same elevation, or null where that is no surprise. */
  sameOver: number | null
  /** Metres a hole starts above the ground, with the report's own shift taken out. */
  aboveGround: (site: Site) => number | null
}

export function footingOf(sites: readonly Site[], groundAt: HeightAt): Footing {
  const { shift } = frameOf(sites, groundAt)
  const known = sites.flatMap(({ elevation, underground, lon, lat }) => {
    const ground = groundAt(lon, lat)
    return elevation === null || underground || ground === null ? [] : [{ elevation, ground }]
  })
  const heights = known.map(({ ground }) => ground)
  const relief = Math.max(...heights) - Math.min(...heights)
  const same = known.length >= LEAST_FITTING && known.every(({ elevation }) => elevation === known[0].elevation)
  return {
    shift,
    factor: elevationFactor(sites, groundAt),
    sameOver: same && relief > OFF_GROUND_M ? relief : null,
    aboveGround: ({ elevation, underground, lon, lat }) => {
      const ground = groundAt(lon, lat)
      return elevation === null || underground || ground === null ? null : elevation - ground - shift
    },
  }
}

/** Whether a report's elevations are in doubt, and starting its holes from the ground would move any enough to see. */
export function isDoubtful({ shift, factor, sameOver, aboveGround }: Footing, sites: readonly Site[]): boolean {
  const furthest = Math.max(...sites.map((site) => Math.abs(aboveGround(site) ?? 0)))
  const inDoubt = factor !== 1 || sameOver !== null || Math.abs(shift) > OFF_GROUND_M || furthest > OFF_GROUND_M
  return inDoubt && furthest >= SEEN_M
}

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
  { log, assays, invalidDepths, invalidGrades }: HoleData,
  sites: readonly Site[],
  footing: Footing | null = null,
  /** Whether 3D has the holes on the ground in place of their recorded elevations. */
  onGround = false,
): Finding[] {
  const found: Finding[] = []
  const add = (level: Finding['level'], title: string, text: string, depth?: number) =>
    found.push({ level, title, text, depth })

  if (invalidDepths)
    add(
      'warning',
      'invalid depths',
      `Skipped ${invalidDepths} log or assay row${invalidDepths === 1 ? '' : 's'} with missing, negative, equal or reversed depths. Check the original report.`,
    )
  if (invalidGrades)
    add(
      'warning',
      'unreadable grades',
      `Left ${invalidGrades} non-numeric or negative metal reading${invalidGrades === 1 ? '' : 's'} out of the calculations. Check the source for qualifiers and units.`,
    )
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
  else if (footing && !site.underground) {
    const { shift, factor, sameOver } = footing
    const aboveGround = footing.aboveGround(site)
    if (factor !== 1)
      add(
        'warning',
        'elevation in the wrong unit',
        `The recorded elevation, ${metres.format(site.elevation)} m, looks like metres that were converted from feet by mistake, as in the rest of this report. It meets the ground at ${metres.format(site.elevation * factor)} m${onGround ? '. 3D uses the ground’s height instead.' : ', so heights between holes in 3D are wrong.'}`,
      )
    else {
      if (Math.abs(shift) > OFF_GROUND_M)
        add(
          'warning',
          'report off the ground',
          `The elevations in this report are mostly about ${metres.format(Math.abs(shift))} m ${shift > 0 ? 'above' : 'below'} the elevation map. ${onGround ? 'The holes are drawn on the ground instead.' : '3D moves the ground to meet them.'}`,
        )
      if (sameOver !== null)
        add(
          'warning',
          'same elevation throughout',
          `Every hole in this report is recorded at ${metres.format(site.elevation)} m, but the ground under them varies by ${metres.format(sameOver)} m. It is probably a rough figure.${onGround ? ' 3D uses the ground’s height instead.' : ''}`,
        )
      if (aboveGround !== null && Math.abs(aboveGround) > OFF_GROUND_M)
        add(
          'warning',
          'off the ground',
          `The recorded elevation is ${metres.format(Math.abs(aboveGround))} m ${aboveGround > 0 ? 'above' : 'below'} the ground ${Math.abs(shift) > OFF_GROUND_M ? 'as moved' : 'on the elevation map'}. The elevation or the location may be wrong.${onGround ? ' 3D uses the ground’s height instead.' : ''}`,
        )
    }
  }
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
