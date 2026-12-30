/**
 * What the reader chooses of how the ride's lifts and lit runs look, and of the company on them (`docs/ski-hills.md`, Lights and cabins): one choice for
 * every hill. The words and the reading of what is known about a hill's lights are here, for the website and Field. It
 * names the game's values as types only, so the page's sidebar does not bring three.js. No DOM access.
 */
import type { CabinDesign, CabinPaint, RideDress } from '@hart-ski-hill/ride'
import { floodlightsSource, type HillFloodlights } from './skiHill'

/** What a hill says of its own night skiing (`hills.json`): its hours in words, where they are published and when read. */
export interface NightSkiing {
  hours: string
  source: string
  read: string
}

export interface DressChoice {
  /** `known`: what is known of the hill. The others hold on every hill. */
  floodlights: 'known' | 'groomed' | 'none'
  cabin: CabinDesign
  cabinPaint: CabinPaint
  others: RideDress['others']
}

export const RIDE_DRESS_KEY = 'pgmaps-ski-ride-dress'
export const DEFAULT_DRESS: DressChoice = {
  floodlights: 'known',
  cabin: 'classic',
  cabinPaint: 'mixed',
  others: 'some',
}

type Options<T extends string> = ReadonlyArray<{ value: T; label: string }>
export const FLOODLIGHTS: Options<DressChoice['floodlights']> = [
  { value: 'known', label: 'As far as known' },
  { value: 'groomed', label: 'Every groomed run' },
  { value: 'none', label: 'Off' },
]
export const CABINS: Options<CabinDesign> = [
  { value: 'classic', label: 'Classic' },
  { value: 'panorama', label: 'Panorama' },
]
export const CABIN_COLOURS: Options<CabinPaint> = [
  { value: 'mixed', label: 'Red and teal' },
  { value: 'red', label: 'Red' },
  { value: 'teal', label: 'Teal' },
  { value: 'yellow', label: 'Yellow' },
  { value: 'green', label: 'Green' },
  { value: 'white', label: 'White' },
  { value: 'black', label: 'Black' },
]

/** Made-up skiers for company. */
export const OTHERS: Options<DressChoice['others']> = [
  { value: 'some', label: 'A few' },
  { value: 'many', label: 'A busy day' },
  { value: 'none', label: 'None' },
]

const oneOf = <T extends string>(options: Options<T>, value: unknown, otherwise: T): T =>
  options.find((option) => option.value === value)?.value ?? otherwise

/** A stored choice; anything unknown is the default. */
export function readDress(stored: string | null): DressChoice {
  let raw: Partial<Record<keyof DressChoice, unknown>> = {}
  try {
    const parsed: unknown = JSON.parse(stored ?? 'null')
    if (parsed && typeof parsed === 'object') raw = parsed
  } catch {
    /* Not ours to read: the defaults stand. */
  }
  return {
    floodlights: oneOf(FLOODLIGHTS, raw.floodlights, DEFAULT_DRESS.floodlights),
    cabin: oneOf(CABINS, raw.cabin, DEFAULT_DRESS.cabin),
    cabinPaint: oneOf(CABIN_COLOURS, raw.cabinPaint, DEFAULT_DRESS.cabinPaint),
    others: oneOf(OTHERS, raw.others, DEFAULT_DRESS.others),
  }
}

/** The hill's own posts win, then the runs the map marks as lit; else a hill known to be open after dark has posts along every groomed run. */
export function rideDress(
  { floodlights, cabin, cabinPaint, others }: DressChoice,
  nightSkiing: NightSkiing | null,
  { runs, lampPosts }: { runs: readonly { lit?: boolean }[]; lampPosts?: readonly unknown[] },
): RideDress {
  const known = nightSkiing && !lampPosts?.length && !runs.some((run) => run.lit) ? 'groomed' : 'mapped'
  return { floodlights: floodlights === 'known' ? known : floodlights, cabin, cabinPaint, others }
}

/** What the lights in the ride stand on, in a line: which runs are lit is rarely published. */
export function lightsNote(
  floodlights: DressChoice['floodlights'],
  nightSkiing: NightSkiing | null,
  mapped: number,
  posts?: HillFloodlights,
): string {
  if (floodlights === 'none') return 'The lift stations and houses are still lit.'
  if (floodlights === 'groomed')
    return posts ? 'For show: posts are made up between the real ones.' : 'For show: where the posts stand is made up.'
  if (posts) return `${floodlightsSource(posts)} How high they are and which way they point is assumed.`
  if (mapped)
    return `${mapped} ${mapped === 1 ? 'run is' : 'runs are'} mapped as lit. The posts are placed by the ride.`
  if (nightSkiing)
    return `Open ${nightSkiing.hours}. Which runs are lit is not published, so the ride lights every groomed one.`
  return 'No run here is mapped as lit.'
}
