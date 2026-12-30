/**
 * What the ski map remembers between visits, as the website remembers it in the browser. Only what differs from the
 * defaults is kept, so a default changed for the website (`skiDefaults.ts`, `terrainOptions.ts`) reaches Field too.
 *
 * Pure: no DOM, React Native or network access.
 */
import { parseConditions, type Conditions } from '@/lib/engines/conditions'
import { DEFAULT_MAP_OPTIONS, parseMapOptions, type MapOptions } from '@/lib/mapOptions/mapOptions'
import { RIDE_DEFAULT_CONDITIONS } from '@/pages/dev-ski-hills/rideEngines'
import { SKI_DEFAULTS } from '@/pages/dev-ski-hills/skiDefaults'
import { skiDestinations, type SkiId } from '@/pages/dev-ski-hills/skiDestinations'
import { skiMapDefaults } from '@/pages/dev-ski-hills/terrainOptions'

const SWITCHES = {
  satellite: SKI_DEFAULTS.satellite as boolean,
  trees: SKI_DEFAULTS.trees as boolean,
  avalanche: SKI_DEFAULTS.avalanche as boolean,
  shading: true as boolean,
  names: true as boolean,
  surroundings: true as boolean,
  /** The online renderer where the phone can use it (`preferRideEngine`). */
  engine: true as boolean,
}
type Switches = typeof SWITCHES
const switches = Object.keys(SWITCHES) as (keyof Switches)[]
const ids = Object.keys(skiDestinations) as SkiId[]

export type SkiChoices = Partial<Switches> & {
  conditions?: Conditions
  hills?: Partial<Record<SkiId, Partial<MapOptions>>>
}
/** An edit to the choices as they stand when it is applied. */
export type ChooseSki = (edit: (now: SkiChoices) => SkiChoices) => void

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const record = (raw: unknown) =>
  raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}

export const hillDefaults = (id: SkiId): MapOptions => ({
  ...DEFAULT_MAP_OPTIONS,
  ...skiMapDefaults(skiDestinations[id].terrainBand),
})
export const hillOptions = (id: SkiId, choices?: SkiChoices) => parseMapOptions(choices?.hills?.[id], hillDefaults(id))

/** As stored. An unknown value is the map as it comes. */
export function readSkiChoices(raw: unknown): SkiChoices | undefined {
  const stored = record(raw)
  const choices: SkiChoices = {}
  for (const key of switches) {
    const value = stored[key]
    if (typeof value === 'boolean' && value !== SWITCHES[key]) choices[key] = value
  }
  const conditions = parseConditions(stored.conditions, RIDE_DEFAULT_CONDITIONS)
  if (!same(conditions, RIDE_DEFAULT_CONDITIONS)) choices.conditions = conditions
  const kept = record(stored.hills)
  for (const id of ids) {
    const defaults = hillDefaults(id)
    const own = Object.entries(parseMapOptions(kept[id], defaults)).filter(
      ([key, value]) => !same(value, defaults[key as keyof MapOptions]),
    )
    if (own.length) choices.hills = { ...choices.hills, [id]: Object.fromEntries(own) }
  }
  return Object.keys(choices).length ? choices : undefined
}

/** Every choice, the defaults standing in for those not made. */
export const skiSettings = ({ conditions = RIDE_DEFAULT_CONDITIONS, hills: _, ...chosen }: SkiChoices = {}) => ({
  ...SWITCHES,
  ...chosen,
  conditions,
})

export const withHillOptions = (choices: SkiChoices, id: SkiId, patch: Partial<MapOptions>): SkiChoices => ({
  ...choices,
  hills: { ...choices.hills, [id]: { ...choices.hills?.[id], ...patch } },
})
