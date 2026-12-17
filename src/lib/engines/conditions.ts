/**
 * The light and weather a page shows (`docs/engine-live-scenes.md`, Light and weather), as one plain value a page can
 * keep: when (the page's own light, a time on the place's clock, or a stated sun), the weather, the cloud and how far
 * one can see. `resolveLight` turns it into numbers every picture can use (the sun's place and colour, the sky's
 * colour), and `conditionsEnvironment` into the engine's `pgmaps-environment`, so the engine and the page's own picture
 * are lit alike. The shared control is `ConditionsFields` (`src/components/ui/light-conditions.tsx`).
 *
 * The weather, cloud and visibility steps are the road view's own (`ENGINE_WEATHER`, `ENGINE_CLOUDS`,
 * `ENGINE_VISIBILITY`), so a page offering them reads as its View options do. Nothing here knows what the page shows.
 * DOM-free and network-free.
 */

import {
  DEFAULT_ENGINE_ENVIRONMENT,
  engineEnvironment,
  ENGINE_WEATHER,
  type EngineEnvironment,
  type EngineLook,
  type EngineWeather,
} from '@/pages/dev-forestry/externalRenderers'
import type { RendererId } from './catalogue'

export {
  ENGINE_CLOUDS as CONDITION_CLOUDS,
  ENGINE_VISIBILITY as CONDITION_VISIBILITY,
} from '@/pages/dev-forestry/externalRenderers'
export { ENGINE_WEATHER as CONDITION_WEATHER }

/** Linear red, green, blue, each 0 to 1. */
export type Rgb = [number, number, number]

/** A sun placed by hand: degrees clockwise from north, and up from the horizon (below it at dusk and night). */
export type StatedSun = { azimuthDegrees: number; elevationDegrees: number }

/** When the light is for. */
export type ConditionsSun =
  /** The page's own light (`PageLight`), as it was before conditions could be chosen. */
  | { kind: 'page' }
  /** `HH:MM` on the place's clock, today there (or on `date`, `YYYY-MM-DD`). */
  | { kind: 'clock'; time: string; date?: string | null }
  /** A named sun placed by hand (`STATED_SUNS`). */
  | { kind: 'stated'; id: StatedSunId }

export type Conditions = {
  sun: ConditionsSun
  weather: EngineWeather
  /** Share of the sky under cloud in clear weather, 0 to 1; overcast, rain and snow are fully clouded. */
  cloudCover: number
  /** How far one can see, km (Koschmieder's law, as `pgmaps-environment`); `NO_HAZE_KM` or more is no haze. */
  visibilityKm: number
}

/** A page's own light, which `{ kind: 'page' }` stands for. */
export type PageLight = StatedSun & { sunColour: Rgb; skyColour: Rgb }

/** The light worked out: what each picture draws. */
export type ResolvedLight = {
  azimuthDegrees: number
  elevationDegrees: number
  /** The sun's light, linear and at most 1 in each channel; black when the sun is below the horizon. */
  sunColour: Rgb
  /** The sky's light, the same. */
  skyColour: Rgb
  weather: EngineWeather
  /** 1 in overcast, rain and snow. */
  cloudCover: number
  visibilityKm: number
}

/**
 * Suns placed by hand for the times a clock cannot name the same everywhere and every day: dusk (the sun just under
 * the horizon, the sky still lit) and night (well under it). Their bearings are those of a winter evening in B.C.
 */
export const STATED_SUNS = {
  dusk: { label: 'Dusk', azimuthDegrees: 235, elevationDegrees: -3 },
  night: { label: 'Night', azimuthDegrees: 0, elevationDegrees: -30 },
} as const satisfies Record<string, StatedSun & { label: string }>
export type StatedSunId = keyof typeof STATED_SUNS

/**
 * Times of day a page can offer besides its own light: ones the sun is up at all year in B.C. On the province's
 * year-round daylight time the December sun at Prince George rises about 9:25, so 9:00 would be before dawn.
 */
export const CONDITION_TIMES: ReadonlyArray<{ value: string; label: string }> = [
  { value: '10:30', label: 'Morning, 10:30' },
  { value: '13:00', label: 'Midday, 13:00' },
  { value: '15:30', label: 'Afternoon, 15:30' },
]

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as Rgb
const round = (c: Rgb): Rgb => c.map((v) => Math.round(clamp01(v) * 1000) / 1000) as Rgb

/** A low sun's light: warm and thinned by the long path through the air. */
const LOW_SUN: Rgb = [1, 0.62, 0.38]
/** A high sun's: near white. */
const HIGH_SUN: Rgb = [1, 0.96, 0.9]
/** The sky's light under a low sun, a high sun, at night, and under cloud. */
const LOW_SKY: Rgb = [0.66, 0.62, 0.86]
const HIGH_SKY: Rgb = [0.8, 0.87, 1]
const NIGHT_SKY: Rgb = [0.3, 0.36, 0.55]
const CLOUD: Rgb = [0.86, 0.87, 0.9]

/**
 * The colours of the sun's and the sky's light for a sun at `elevationDegrees` under `cloudCover`: warm and violet near
 * the horizon, near white high up; no sunlight below the horizon and a dim blue sky through dusk into night; cloud
 * greys both. A rule of thumb for drawing, not a radiative model.
 */
export function lightColours(elevationDegrees: number, cloudCover: number): { sunColour: Rgb; skyColour: Rgb } {
  const high = smooth(-1, 30, elevationDegrees)
  const up = smooth(-4, 1, elevationDegrees)
  const cloud = clamp01(cloudCover)
  let sun = mix(LOW_SUN, HIGH_SUN, high)
  sun = mix(sun, CLOUD, cloud * 0.8)
  sun = sun.map((v) => v * up) as Rgb
  let sky = mix(LOW_SKY, HIGH_SKY, high)
  sky = mix(NIGHT_SKY, sky, smooth(-12, 0, elevationDegrees))
  const dim = 0.35 + 0.65 * smooth(-10, 5, elevationDegrees)
  sky = mix(sky, CLOUD.map((v) => v * dim) as Rgb, cloud * 0.7)
  return { sunColour: round(sun), skyColour: round(sky) }
}

/** Where the sun is at a clock time at a place: read on the site's clock and placed as the road view places it. */
function clockSun(time: string, date: string | null | undefined, place: { lng: number; lat: number }, today: Date) {
  return engineEnvironment({ ...DEFAULT_ENGINE_ENVIRONMENT, date: date ?? null, time }, place, today).sunPosition
}

/** The weather a stored value names, or clear; cloud as `pgmaps-environment` reads it (full but in clear weather). */
function weatherOf(conditions: Conditions): { weather: EngineWeather; cloudCover: number } {
  const weather = ENGINE_WEATHER.some((entry) => entry.id === conditions.weather) ? conditions.weather : 'clear'
  return { weather, cloudCover: weather === 'clear' ? clamp01(conditions.cloudCover) : 1 }
}

/** The light the conditions stand for at a place: `page` is the page's own light, given. */
export function resolveLight(
  conditions: Conditions,
  { place, today, page }: { place: { lng: number; lat: number }; today: Date; page: PageLight },
): ResolvedLight {
  const { weather, cloudCover } = weatherOf(conditions)
  const visibilityKm =
    Number.isFinite(conditions.visibilityKm) && conditions.visibilityKm > 0 ? conditions.visibilityKm : 25
  const sun = conditions.sun
  if (sun.kind === 'page') {
    const colours =
      cloudCover > 0 ? lightColoursUnder(page, cloudCover) : { sunColour: page.sunColour, skyColour: page.skyColour }
    return {
      azimuthDegrees: page.azimuthDegrees,
      elevationDegrees: page.elevationDegrees,
      ...colours,
      weather,
      cloudCover,
      visibilityKm,
    }
  }
  const placed =
    sun.kind === 'clock'
      ? clockSun(sun.time, sun.date, place, today)
      : STATED_SUNS[sun.id in STATED_SUNS ? sun.id : 'dusk']
  return {
    azimuthDegrees: Math.round(placed.azimuthDegrees * 100) / 100,
    elevationDegrees: Math.round(placed.elevationDegrees * 100) / 100,
    ...lightColours(placed.elevationDegrees, cloudCover),
    weather,
    cloudCover,
    visibilityKm,
  }
}

/** The page's own colours greyed by cloud, as `lightColours` greys its own. */
function lightColoursUnder(page: PageLight, cloudCover: number): { sunColour: Rgb; skyColour: Rgb } {
  const ruled = lightColours(page.elevationDegrees, cloudCover)
  const clear = lightColours(page.elevationDegrees, 0)
  const shift = (own: Rgb, cloudy: Rgb, bare: Rgb) =>
    round(own.map((v, i) => (bare[i] > 0 ? (v * cloudy[i]) / bare[i] : cloudy[i])) as Rgb)
  return {
    sunColour: shift(page.sunColour, ruled.sunColour, clear.sunColour),
    skyColour: shift(page.skyColour, ruled.skyColour, clear.skyColour),
  }
}

/**
 * The engine's environment for a resolved light: the road view's `engineEnvironment` for the place's clock, with the
 * sun put where the light says (`sun: 'true'`: below the horizon it is dusk or night), and the light's colours and the
 * snow on the trees for an engine that takes them (the session sends each only to one that lists it).
 */
export function conditionsEnvironment(
  light: ResolvedLight,
  {
    conditions,
    place,
    today,
    renderer,
    ground,
    look = 'photo',
    canopySnow,
    colourScale = 1,
  }: {
    /** The choice the light came from: a clock time is written into the environment's date and time. */
    conditions?: Conditions
    place: { lng: number; lat: number }
    today: Date
    renderer: RendererId
    ground: 'bare' | 'snow'
    look?: EngineLook
    canopySnow?: number
    /**
     * How far the light's colours are taken for this engine, 0 (its own white light) to 1 (as resolved): an engine
     * whose own light already has some colour needs less.
     */
    colourScale?: number
  },
): EngineEnvironment {
  const clock = conditions?.sun.kind === 'clock' ? conditions.sun : null
  const time = clock ? clock.time : DEFAULT_ENGINE_ENVIRONMENT.time
  const date = clock ? (clock.date ?? null) : null
  const environment = engineEnvironment(
    {
      ...DEFAULT_ENGINE_ENVIRONMENT,
      date,
      time,
      ground,
      weather: light.weather,
      cloudCover: light.cloudCover,
      visibilityKm: light.visibilityKm,
      look,
    },
    place,
    today,
    renderer,
  )
  const towards = (c: Rgb): Rgb => round(c.map((v) => 1 + (v - 1) * colourScale) as Rgb)
  // Below the horizon the sun's colour is black; the engine's own darkness takes over there.
  const sunColour = light.elevationDegrees > 0 ? towards(scaleToMax(light.sunColour)) : ([1, 1, 1] as Rgb)
  return {
    ...environment,
    sun: 'true',
    sunPosition: { elevationDegrees: light.elevationDegrees, azimuthDegrees: light.azimuthDegrees },
    sunColour,
    skyColour: towards(scaleToMax(light.skyColour)),
    // A sun a few degrees up is still plainly day: the engine holds its exposure as a camera would.
    exposure: 'auto',
    ...(canopySnow === undefined ? {} : { canopySnow: clamp01(canopySnow) }),
  }
}

/** A colour with its brightest channel at 1: an engine takes a colour as a tint of its own light, not a dimming. */
function scaleToMax(c: Rgb): Rgb {
  const top = Math.max(...c)
  return top > 0 ? (c.map((v) => v / top) as Rgb) : [1, 1, 1]
}

/** A stored value read back: anything missing or of the wrong type is the default's. */
export function parseConditions(raw: unknown, fallback: Conditions): Conditions {
  const value = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const sun = value.sun as Record<string, unknown> | undefined
  const parsedSun: ConditionsSun =
    sun?.kind === 'clock' && typeof sun.time === 'string' && /^\d{1,2}:\d{2}$/.test(sun.time)
      ? { kind: 'clock', time: sun.time }
      : sun?.kind === 'stated' && typeof sun.id === 'string' && sun.id in STATED_SUNS
        ? { kind: 'stated', id: sun.id as StatedSunId }
        : sun?.kind === 'page'
          ? { kind: 'page' }
          : fallback.sun
  const weather = ENGINE_WEATHER.find((entry) => entry.id === value.weather)?.id ?? fallback.weather
  const number = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
  return {
    sun: parsedSun,
    weather,
    cloudCover: clamp01(number(value.cloudCover, fallback.cloudCover)),
    visibilityKm: Math.max(0.5, number(value.visibilityKm, fallback.visibilityKm)),
  }
}

/** The key a control uses for a sun choice, and back. */
export function sunKey(sun: ConditionsSun): string {
  return sun.kind === 'page' ? 'page' : sun.kind === 'clock' ? `clock:${sun.time}` : `stated:${sun.id}`
}
export function sunFromKey(key: string): ConditionsSun {
  if (key.startsWith('clock:')) return { kind: 'clock', time: key.slice(6) }
  if (key.startsWith('stated:') && key.slice(7) in STATED_SUNS)
    return { kind: 'stated', id: key.slice(7) as StatedSunId }
  return { kind: 'page' }
}
