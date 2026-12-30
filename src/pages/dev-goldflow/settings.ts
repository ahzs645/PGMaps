/** What a person can change, and the run requests it makes. Free of DOM access. */
import type { Bed, StorageOptions } from '@/lib/goldflow/storage'
import { renewalDays } from '@/lib/goldflow/storage'
import type { StorageCase } from '@/lib/goldflow/trials'
import type { DrawsRequest, StorageRequest, TransportRequest } from '@/lib/goldflow/runs.worker'
import { covers, waterFor, type Season, type StoneProfile, type Study } from '@/lib/goldflow/study'
import { CELSIUS, temperaturesFor, USUAL_CELSIUS, viscosityAt } from '@/lib/goldflow/temperature'
import type { Flow } from '@/lib/goldflow/water'
import { flowBetween, normalFlow } from '@/lib/goldflow/water'
import { evenEdges, ZONES } from '@/lib/goldflow/zones'

export const SIZES = [0.05, 0.1, 0.5, 1, 3].map((mm) => mm / 1000)
export const FRAMES = 121

export interface GrainSettings {
  count: number
  density: number
  shape: number
  /** Of the water, °C. */
  temperature: number
  roughness: number
  minutes: number
  release: number
  deposition: boolean
  remobilization: boolean
  seed: number
}
export const grainDefaults = (study: Study): GrainSettings => ({
  count: study.count,
  density: 19320,
  shape: 0.8,
  temperature: USUAL_CELSIUS,
  roughness: 1,
  minutes: study.duration / 60,
  release: study.releaseWindow,
  deposition: true,
  remobilization: true,
  seed: 1,
})

export const STARTS = [
  { id: 'top', label: 'The top of the creek' },
  { id: 'spread', label: 'All along the creek' },
  { id: 'stretch', label: 'One stretch of it' },
] as const

/** How a run is counted. Changing these does not run the days again. */
export interface ZoneSettings {
  /** The day, from 1, whose grains at rest are followed. Null for the last day any are let go. */
  follow: number | null
  /** Equal zones along the creek, and how far down it they are moved, metres. */
  count: number
  shift: number
  /** Where zones begin and end once a person has moved an edge, metres. */
  moved: number[] | null
}
export const zoneDefaults = (): ZoneSettings => ({ follow: null, count: ZONES, shift: 0, moved: null })
export const edgesOf = (length: number, { count, shift, moved }: ZoneSettings): number[] =>
  moved ?? evenEdges(length, count, shift)
/** The day grains are followed from, counted from 0. */
export const firstDay = ({ follow }: ZoneSettings, releaseDays: number, days: number) =>
  Math.max(1, Math.min(follow ?? releaseDays, days)) - 1

export interface StorageSettings {
  season: string
  /** A water table's id, or `reach` for Manning's in each reach. */
  water: string
  stone: string
  /** Each day's own water temperature, from the study's record of it. */
  daily: boolean
  repeats: number
  releaseDays: number
  /** Where grains are let go: the top of the creek, all along it, or between two distances down it, metres. */
  start: (typeof STARTS)[number]['id']
  startFrom: number
  startTo: number
  open: number
  layers: number
  span: number
  renew: boolean
  exchange: boolean
  cracks: { on: boolean; open: number; aperture: number; depth: number; mantle: number; shear: number }
}
/** The water a season starts with: a solver's where the study has it for those days. */
export function waterOf(study: Study, season: string): string {
  const named = study.waters.find(({ id }) => id === season)
  return named?.id ?? study.waters[0]?.id ?? 'reach'
}
export function storageDefaults(study: Study): StorageSettings {
  const season = study.seasons[0]?.id ?? ''
  return {
    season,
    water: waterOf(study, season),
    stone: study.stones[0].id,
    daily: false,
    repeats: study.id === 'example' ? 2 : 3,
    releaseDays: 2,
    start: 'top',
    startFrom: 0,
    startTo: Math.round(study.network.length / 2),
    open: 1,
    layers: 1,
    span: 150,
    renew: true,
    exchange: true,
    cracks: { on: false, open: 0.5, aperture: 10, depth: 0.1, mantle: 0, shear: 0.05 },
  }
}

const kindOf = ({ density, shape, temperature }: GrainSettings) => ({
  density,
  shape,
  viscosity: viscosityAt(temperature),
})
export const releaseOf = (study: Study, grains: GrainSettings) => ({
  kind: kindOf(grains),
  sizes: SIZES,
  count: grains.count,
  window: grains.release,
  sources: study.sources,
})
export const optionsOf = (grains: GrainSettings, frames = FRAMES) => ({
  duration: grains.minutes * 60,
  frames,
  deposition: grains.deposition,
  remobilization: grains.remobilization,
  seed: grains.seed,
})

export const transportRequest = (study: Study, grains: GrainSettings): TransportRequest => ({
  kind: 'transport',
  network: study.network,
  discharges: study.scenarios.map(({ discharge }) => discharge),
  roughness: grains.roughness,
  release: releaseOf(study, grains),
  options: optionsOf(grains),
})

export const drawsRequest = (
  study: Study,
  grains: GrainSettings,
  discharge: number,
  draws: number,
  spread: number,
): DrawsRequest => ({
  kind: 'draws',
  network: study.network,
  discharge,
  roughness: grains.roughness,
  release: { ...releaseOf(study, grains), count: Math.min(grains.count, 1000) },
  options: optionsOf(grains, 2),
  draws,
  spread,
})

export const seasonOf = (study: Study, { season }: StorageSettings): Season | null =>
  study.seasons.find(({ id }) => id === season) ?? study.seasons[0] ?? null

/** Why a water table cannot be used for a season, or null. */
export function waterProblem(season: Season | null, table: Map<number, Flow> | null, fills: boolean): string | null {
  return season && table && !fills && !covers(season.days, table)
    ? 'This water table does not have these days. Choose another water table or other days.'
    : null
}

const datesOf = ({ days }: Season) => days.map(({ date }) => date)
/** Whether the study has a temperature for every day of a season. */
export const hasTemperatures = ({ temperatures }: Study, season: Season) =>
  !!temperaturesFor(temperatures, datesOf(season))
export const temperatureProblem = (study: Study, season: Season | null, { daily }: StorageSettings): string | null =>
  daily && season && !hasTemperatures(study, season)
    ? 'The temperatures measured here do not cover these days. Choose other days, or one temperature, under Settings.'
    : null

/** Years in order are run once: the point is what each does to what the last one left. */
export const repeatsOf = (season: Season, { repeats }: StorageSettings) => (season.starts ? 1 : repeats)
/** The day, from 0, each year or repeat begins. */
export const startsOf = (season: Season, settings: StorageSettings): number[] =>
  season.starts ?? Array.from({ length: repeatsOf(season, settings) }, (_, time) => time * season.days.length)

/** Each year, or each time the days repeat: its highest flow, and the followed grains not yet moved at its end. */
export function spellsOf(
  season: Season,
  settings: StorageSettings,
  days: readonly { discharge: number }[],
  stayed: readonly (number | null)[],
  first: number,
) {
  const starts = startsOf(season, settings)
  return starts.map((start, index) => {
    const end = (starts[index + 1] ?? days.length) - 1
    const from = season.days[start % season.days.length].date
    const to = season.days[end % season.days.length].date
    return {
      start,
      end,
      label: season.starts ? `${from} to ${to}` : `Time ${index + 1}, days ${start + 1} to ${end + 1}`,
      /** The year alone, or the count. */
      short: season.starts ? from.slice(0, 4) : `Time ${index + 1}`,
      peak: days.slice(start, end + 1).reduce((most, { discharge }) => Math.max(most, discharge), 0),
      left: end >= first ? (stayed[end] ?? null) : null,
    }
  })
}

/** The reaches grains start from, each as likely as the next. Only the main creek: the map and charts follow it. */
export function sourcesOf({ network }: Study, { start, startFrom, startTo }: StorageSettings): number[] {
  const { stem, station } = network
  if (start === 'top') return [stem[0]]
  if (start === 'spread') return [...stem]
  const [from, to] = [Math.min(startFrom, startTo), Math.max(startFrom, startTo)]
  const inside = stem.filter((reach) => station[reach] >= from && station[reach] < to)
  return inside.length ? inside : [stem.filter((reach) => station[reach] <= from).at(-1) ?? stem[0]]
}

const bedOf = (settings: StorageSettings, { stone, mix }: StoneProfile, open: number): Bed => {
  const { on, open: cracked, aperture, depth, mantle, shear } = settings.cracks
  return {
    stone,
    ...(mix && { mix }),
    open,
    layers: settings.layers,
    span: settings.span,
    exchange: settings.exchange,
    slots: on ? { open: cracked, aperture: aperture / 1000, depth, mantle, shear } : null,
  }
}

/** Short enough for a legend of five. */
const BED_NAMES: Record<string, string> = {
  mixed: 'Stones only',
  blocked: 'Sand blocks gaps',
  loose: 'Sand also loosens it',
}

/**
 * Beds to set beside each other: what the study says of its stones, read in different ways, then fewer gaps open.
 * Where stones were described as a mix, the single-size readings of them are left to the settings.
 */
export function bedCases(study: Study, settings: StorageSettings): StorageCase[] {
  const mixed = study.stones.findIndex(({ id }) => id === 'mixed')
  const stones = mixed < 0 ? study.stones : study.stones.slice(mixed)
  const { open } = settings
  return [
    ...stones.map((profile) => ({
      id: profile.id,
      label: BED_NAMES[profile.id] ?? profile.label,
      change: { bed: bedOf(settings, profile, open) },
    })),
    { id: 'quarter', label: 'A quarter of the gaps', change: { bed: bedOf(settings, stones[0], open / 4) } },
    { id: 'closed', label: 'No gaps', change: { bed: bedOf(settings, stones[0], 0) } },
  ]
}

function dailyViscosities(study: Study, season: Season, settings: StorageSettings): number[] | null {
  const once = temperaturesFor(study.temperatures, datesOf(season))?.map(viscosityAt)
  return once ? Array.from({ length: repeatsOf(season, settings) }, () => once).flat() : null
}

const COMPARED_CELSIUS = [2, 5, 10, 15, USUAL_CELSIUS]
/** The same run in water of other temperatures, and with each day's own where they were measured. */
export function temperatureCases(
  study: Study,
  grains: GrainSettings,
  settings: StorageSettings,
  season: Season | null,
): StorageCase[] {
  const daily = season && dailyViscosities(study, season, settings)
  return [
    ...(daily ? [{ id: 'daily', label: 'Each day’s own', change: { viscosities: daily } }] : []),
    ...COMPARED_CELSIUS.map((temperature) => ({
      id: String(temperature),
      label: `${temperature} °C`,
      change: { kind: kindOf({ ...grains, temperature }), viscosities: null },
    })),
  ]
}

/** The storage run for these settings. `table` is null for Manning's water. */
export function storageOptions(
  study: Study,
  grains: GrainSettings,
  settings: StorageSettings,
  season: Season,
  table: Map<number, Flow> | null,
): StorageOptions {
  const { network } = study
  const fills = study.waters.some(({ id, fills: does }) => id === settings.water && does)
  const make = table
    ? fills
      ? (discharge: number) => flowBetween(table, network, discharge, grains.roughness)
      : null
    : (discharge: number) => normalFlow(network, discharge, grains.roughness)
  const once = waterFor(season.days, table, make)
  const days = Array.from({ length: repeatsOf(season, settings) }, () => once).flat()
  return {
    network,
    days,
    sizes: SIZES,
    kind: kindOf(grains),
    viscosities: settings.daily ? dailyViscosities(study, season, settings) : null,
    count: grains.count,
    releaseDays: settings.releaseDays,
    sources: sourcesOf(study, settings),
    bed: bedOf(settings, study.stones.find(({ id }) => id === settings.stone) ?? study.stones[0], settings.open),
    renew: settings.renew
      ? renewalDays(
          days.map(({ discharge }) => discharge),
          startsOf(season, settings),
        )
      : [],
    seed: grains.seed,
  }
}
export const storageRequest = (options: StorageOptions): StorageRequest => ({ kind: 'storage', options })

const SETTINGS_FORMAT = 'pgmaps-goldflow-settings'

export interface Settings {
  grains: GrainSettings
  storage: StorageSettings
  zones: ZoneSettings
}
export const settingsText = (study: Study, settings: Settings) =>
  JSON.stringify({ format: SETTINGS_FORMAT, version: 1, study: study.id, ...settings }, null, 2)

/** The values of `read` that are of the same kind as what they replace; the rest stay as they were. */
function over<T extends object>(base: T, read: unknown): T {
  const given = (typeof read === 'object' && read !== null ? read : {}) as Record<string, unknown>
  return Object.fromEntries(
    Object.entries(base).map(([key, value]) => {
      const next = given[key]
      if (typeof value === 'object' && value !== null) return [key, over(value as object, next)]
      return [key, typeof next === typeof value && (typeof next !== 'number' || Number.isFinite(next)) ? next : value]
    }),
  ) as T
}
const within = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

export const MOST_ZONES = 60
/** Zones from a file, or the plain ones for any part that does not fit this creek. */
function readZones(read: unknown, length: number): ZoneSettings {
  const { follow, count, shift, moved } = (typeof read === 'object' && read !== null ? read : {}) as Record<
    string,
    unknown
  >
  const plain = zoneDefaults()
  const real = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
  const edges = Array.isArray(moved) && moved.length <= MOST_ZONES + 2 && moved.every(real) ? moved : null
  const fits =
    edges && edges.length > 1 && edges[0] === 0 && Math.abs(edges.at(-1)! - length) < 0.01
      ? edges.every((edge, index) => index === 0 || edge > edges[index - 1])
      : false
  return {
    follow: real(follow) ? Math.max(1, Math.round(follow)) : null,
    count: real(count) ? Math.round(within(count, 1, MOST_ZONES)) : plain.count,
    shift: real(shift) ? within(shift, 0, length) : plain.shift,
    moved: fits ? edges : null,
  }
}

/** Reads a saved settings file. Throws with a reason a person can act on. */
export function readSettings(text: string, study: Study): Settings {
  let read: Record<string, unknown> | null = null
  try {
    read = JSON.parse(text) as Record<string, unknown>
  } catch {
    /* Said below. */
  }
  if (read?.format !== SETTINGS_FORMAT) throw Error('That is not a settings file saved from this page.')
  const grains = over(grainDefaults(study), read.grains)
  const storage = over(storageDefaults(study), read.storage)
  const known = <T extends { id: string }>(items: readonly T[], id: string, fallback: string) =>
    items.some((item) => item.id === id) ? id : fallback
  const plain = storageDefaults(study)
  return {
    grains: {
      ...grains,
      count: Math.round(within(grains.count, 100, 10000)),
      minutes: within(grains.minutes, 1, 1440),
      density: within(grains.density, 1100, 22000),
      shape: within(grains.shape, 0.1, 1),
      temperature: within(grains.temperature, ...CELSIUS),
      roughness: within(grains.roughness, 0.3, 3),
      release: within(grains.release, 0, 86400),
    },
    storage: {
      ...storage,
      season: known(study.seasons, storage.season, plain.season),
      water: storage.water === 'reach' ? 'reach' : known(study.waters, storage.water, plain.water),
      stone: known(study.stones, storage.stone, plain.stone),
      repeats: Math.round(within(storage.repeats, 1, 6)),
      releaseDays: Math.round(within(storage.releaseDays, 1, 10)),
      start: known(STARTS, storage.start, plain.start) as StorageSettings['start'],
      startFrom: within(storage.startFrom, 0, study.network.length),
      startTo: within(storage.startTo, 0, study.network.length),
      open: within(storage.open, 0, 1),
      layers: Math.round(within(storage.layers, 1, 6)),
      span: within(storage.span, 10, 1000),
    },
    zones: readZones(read.zones, study.network.length),
  }
}
