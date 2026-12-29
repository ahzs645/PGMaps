/** What a person can change, and the run requests it makes. Free of DOM access. */
import type { Bed, StorageOptions } from '@/lib/goldflow/storage'
import { renewalDays } from '@/lib/goldflow/storage'
import type { DrawsRequest, StorageRequest, TransportRequest } from '@/lib/goldflow/runs.worker'
import { covers, waterFor, type Season, type Study } from '@/lib/goldflow/study'
import type { Flow } from '@/lib/goldflow/water'
import { normalFlow } from '@/lib/goldflow/water'

export const SIZES = [0.05, 0.1, 0.5, 1, 3].map((mm) => mm / 1000)
export const FRAMES = 121

export interface GrainSettings {
  count: number
  density: number
  shape: number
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
  roughness: 1,
  minutes: study.duration / 60,
  release: study.releaseWindow,
  deposition: true,
  remobilization: true,
  seed: 1,
})

export interface StorageSettings {
  season: string
  /** A water table's id, or `reach` for Manning's in each reach. */
  water: string
  stone: string
  repeats: number
  releaseDays: number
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
    repeats: study.id === 'example' ? 2 : 3,
    releaseDays: 2,
    open: 1,
    layers: 1,
    span: 150,
    renew: true,
    exchange: true,
    cracks: { on: false, open: 0.5, aperture: 10, depth: 0.1, mantle: 0, shear: 0.05 },
  }
}

export const releaseOf = (study: Study, grains: GrainSettings) => ({
  kind: { density: grains.density, shape: grains.shape },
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
export function waterProblem(season: Season | null, table: Map<number, Flow> | null): string | null {
  return season && table && !covers(season.days, table)
    ? 'This water table does not have these days. Choose another water table or other days.'
    : null
}

/** The storage run for these settings. `table` is null for Manning's water. */
export function storageOptions(
  study: Study,
  grains: GrainSettings,
  settings: StorageSettings,
  season: Season,
  table: Map<number, Flow> | null,
): StorageOptions {
  const once = waterFor(season.days, table, (discharge) => normalFlow(study.network, discharge, grains.roughness))
  const stones = study.stones.find(({ id }) => id === settings.stone) ?? study.stones[0]
  const { on, open, aperture, depth, mantle, shear } = settings.cracks
  const bed: Bed = {
    stone: stones.stone,
    ...(stones.mix && { mix: stones.mix }),
    open: settings.open,
    layers: settings.layers,
    span: settings.span,
    exchange: settings.exchange,
    slots: on ? { open, aperture: aperture / 1000, depth, mantle, shear } : null,
  }
  return {
    network: study.network,
    days: Array.from({ length: settings.repeats }, () => once).flat(),
    sizes: SIZES,
    kind: { density: grains.density, shape: grains.shape },
    count: grains.count,
    releaseDays: settings.releaseDays,
    // Only the main creek: its map and charts are laid out along it.
    sources: [study.network.stem[0]],
    bed,
    renew: settings.renew
      ? renewalDays(
          season.days.map(({ discharge }) => discharge),
          settings.repeats,
        )
      : [],
    seed: grains.seed,
  }
}
export const storageRequest = (options: StorageOptions): StorageRequest => ({ kind: 'storage', options })

const SETTINGS_FORMAT = 'pgmaps-goldflow-settings'

export const settingsText = (study: Study, grains: GrainSettings, storage: StorageSettings) =>
  JSON.stringify({ format: SETTINGS_FORMAT, version: 1, study: study.id, grains, storage }, null, 2)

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

/** Reads a saved settings file. Throws with a reason a person can act on. */
export function readSettings(text: string, study: Study): { grains: GrainSettings; storage: StorageSettings } {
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
      open: within(storage.open, 0, 1),
      layers: Math.round(within(storage.layers, 1, 6)),
      span: within(storage.span, 10, 1000),
    },
  }
}
