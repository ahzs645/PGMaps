/**
 * How the campus model is shown beside a photo: in which light, and by what it is drawn. A photo is compared in an even
 * morning light unless a person asks for another, as a model in the dark has no edges to hold a photo against. No DOM.
 */
import { parseConditions, resolveLight, type Conditions, type ResolvedLight } from '@/lib/engines/conditions'
import { readGateChoice, type GateChoice } from '../gates'
import type { Theatre } from '../hallFrames'
import { WALK_CONDITIONS, WALK_LIGHT } from './engines'

export const CAMPUS = { lng: -122.814, lat: 53.8925 }

export const modelLights = {
  day: 'Even daylight',
  photo: 'As when the photo was taken',
  chosen: 'Chosen here',
} as const
export type ModelLight = keyof typeof modelLights

export interface ModelSettings {
  light: ModelLight
  /** For `chosen`. */
  conditions: Conditions
  /** Drawn by an engine, where one can: it is slower to start, and has no rooms. */
  detailed: boolean
  /** The seats of the lecture theatre and their tables, for a photo of the empty steps or of open tables. */
  theatre: Theatre
  /** Whether the Bookstore's folding gate is shut. By its hours, that is when the photo was taken. */
  gate: GateChoice
}
export const MODEL_SETTINGS: ModelSettings = {
  light: 'day',
  conditions: { ...WALK_CONDITIONS, sun: { kind: 'clock', time: '15:30' } },
  detailed: false,
  theatre: 'seats',
  gate: 'hours',
}
const theatres: readonly Theatre[] = ['steps', 'seats', 'tablets']

/** Settings that were kept, whatever is wrong with them. */
export function readModelSettings(raw: unknown): ModelSettings {
  const kept = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof ModelSettings, unknown>>
  const light = (Object.keys(modelLights) as ModelLight[]).find((one) => one === kept.light)
  return {
    light: light ?? MODEL_SETTINGS.light,
    conditions: parseConditions(kept.conditions, MODEL_SETTINGS.conditions),
    detailed: kept.detailed === true,
    theatre: theatres.find((one) => one === kept.theatre) ?? MODEL_SETTINGS.theatre,
    gate: readGateChoice(kept.gate),
  }
}

const TIME = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/
/** The light over the campus at a photo's time. One without a zone is of the campus's own clock. */
export function lightOfTime(time: string | undefined): ResolvedLight | undefined {
  const [, date, clock] = TIME.exec(time ?? '') ?? []
  if (!time || !date) return
  const zoned = /([zZ]|[+-]\d{2}:\d{2})$/.test(time)
  const today = new Date(zoned ? time : 0)
  if (Number.isNaN(today.getTime())) return
  const sun: Conditions['sun'] = zoned ? { kind: 'now' } : { kind: 'clock', date, time: clock }
  return resolveLight({ ...WALK_CONDITIONS, sun }, { place: CAMPUS, today, page: WALK_LIGHT })
}

/** The light that the settings ask for. A photo with no time has the even one. */
export function modelLight({ light, conditions }: ModelSettings, time: string | undefined, today: Date): ResolvedLight {
  const own = light === 'photo' ? lightOfTime(time) : undefined
  return (
    own ?? resolveLight(light === 'chosen' ? conditions : WALK_CONDITIONS, { place: CAMPUS, today, page: WALK_LIGHT })
  )
}
