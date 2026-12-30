/**
 * The light and weather a page shows (`docs/engine-live-scenes.md`, Light and weather), as one plain value a page can
 * keep: when (now, the page's own light, a date and time on the place's clock, or a stated sun), the weather, the cloud,
 * how far one can see and the ground. `resolveLight` is the one place that turns it into numbers every picture can use
 * (the sun's place and colour, the sky's colour, and the moment they are of). An engine is sent those same numbers:
 * `lightEnvironment` makes the plain `pgmaps-environment` (a still scene), and `conditionsEnvironment` adds the fields
 * of a live one. The shared control is `ConditionsFields` (`src/components/ui/light-conditions.tsx`).
 *
 * The weather, cloud and visibility steps are the ones the road view's View options offer (`ENGINE_WEATHER`,
 * `ENGINE_CLOUDS`, `ENGINE_VISIBILITY`, `environment.ts`), so a page offering them reads as its View options do. Nothing here knows what the page shows.
 * DOM-free and network-free.
 */

import { sunPosition } from '@/lib/geo/solarPosition'
import type { RendererId } from './catalogue'
import {
  clockMoment,
  ENGINE_WEATHER,
  environmentMessage,
  ENVIRONMENT_FALLBACK,
  NEUTRAL_FOREST_LIGHT,
  siteZone,
  sunOver,
  type EngineEnvironment,
  type EngineLook,
  type EngineSun,
  type EngineWeather,
  type ForestLight,
  type SiteMoment,
} from './environment'

export { ENGINE_CLOUDS as CONDITION_CLOUDS, ENGINE_VISIBILITY as CONDITION_VISIBILITY } from './environment'
export { ENGINE_WEATHER as CONDITION_WEATHER }

/** Linear red, green, blue, each 0 to 1. */
export type Rgb = [number, number, number]

/** A sun placed by hand: degrees clockwise from north, and up from the horizon (below it at dusk and night). */
export type StatedSun = { azimuthDegrees: number; elevationDegrees: number }

/** When the light is for. */
export type ConditionsSun =
  /** This moment: the real sun over the place. A page shows it again every minute (`NOW_STEP_MS`) as the sun moves. */
  | { kind: 'now' }
  /** The page's own light (`PageLight`), as it was before conditions could be chosen. */
  | { kind: 'page' }
  /** `HH:MM` on the place's clock, today there (or on `date`, `YYYY-MM-DD`), read in `timeZone` when given. */
  | { kind: 'clock'; time: string; date?: string | null; timeZone?: string | null }
  /** A named sun placed by hand (`STATED_SUNS`). */
  | { kind: 'stated'; id: StatedSunId }

export type Conditions = {
  sun: ConditionsSun
  weather: EngineWeather
  /** Share of the sky under cloud in clear weather, 0 to 1; overcast, rain and snow are fully clouded. */
  cloudCover: number
  /** How far one can see, km (Koschmieder's law, as `pgmaps-environment`); `NO_HAZE_KM` or more is no haze. */
  visibilityKm: number
  /** Snow lying on the ground, or bare; absent, bare (`conditionsEnvironment` lets the page say). */
  ground?: 'bare' | 'snow'
}

/** The moon: where it is in the sky, and how full (1 a full moon on a clear night). As `pgmaps-environment`'s `nightLight`. */
export type NightLight = { azimuthDegrees: number; elevationDegrees: number; strength: number }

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
  ground: 'bare' | 'snow'
  /**
   * The moment this light is of: now, the time on the clock, or for a light that is a look rather than a moment (the
   * page's own, a stated sun) the moment of the day whose sun stands nearest to it (`momentOfSun`).
   */
  moment: SiteMoment
  /**
   * The moon for whenever the sun is down (`moonFor`). Its strength is the moon's own: each picture
   * dims it by the cloud, as `pgmaps-environment` asks an engine to.
   */
  nightLight: NightLight
}

/**
 * A stated moon, not an ephemeris: a night ride should be lit the same readable way every night, whatever the moon's
 * real phase and whether it is up. It is a bright gibbous moon (0.85), opposite the sun, as a near-full moon rises
 * against the setting sun, and it climbs as the sun sinks: low in the east at dusk (about 12° when the sun is 3°
 * under), high in the south by night (about 44° when the sun is 30° under). While the sun is up it waits low (8°),
 * unseen: an engine and a page's own picture take no light from it until the sun has gone down.
 */
export function moonFor(sun: StatedSun): NightLight {
  return {
    azimuthDegrees: Math.round(((((sun.azimuthDegrees + 180) % 360) + 360) % 360) * 100) / 100,
    elevationDegrees: Math.round(Math.min(45, Math.max(8, 8 - sun.elevationDegrees * 1.2)) * 100) / 100,
    strength: MOON_STRENGTH,
  }
}

/** The stated moon's strength: a bright gibbous moon. */
export const MOON_STRENGTH = 0.85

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

const MINUTE_MS = 60_000

/**
 * The moment of a day whose sun stands nearest to one placed by hand, to the minute: the one at its height, in the half
 * of the day its bearing is nearer; when that day's sun never reaches the height, the one that comes closest (noon for
 * a sun too high, midnight for one too low). `day` is any instant of the day, read in the place's zone.
 *
 * Why height first: an engine takes only the year from `dateTime`, or (threejs-worldgen) starts its sky's own clock
 * there and moves it by up to half an hour to the sun's height. A clock that said two in the afternoon for a stated
 * night would light that night by day.
 */
export function momentOfSun(sun: StatedSun, place: { lng: number; lat: number }, day: Date): SiteMoment {
  const timeZone = siteZone(null, place)
  const start = clockMoment({ time: '00:00', timeZone }, place, day).instant
  const bearingOff = (azimuth: number) => Math.abs(((((azimuth - sun.azimuthDegrees) % 360) + 540) % 360) - 180)
  // The sun climbs in the east and sinks in the west, so each half of the day has one moment nearest the height.
  const nearest = [null, null] as Array<{ instant: number; off: number; turn: number } | null>
  for (let minute = 0; minute < 24 * 60; minute++) {
    const instant = start + minute * MINUTE_MS
    const at = sunPosition(instant, place)
    const half = at.azimuthDegrees < 180 ? 0 : 1
    const off = Math.abs(at.elevationDegrees - sun.elevationDegrees)
    const best = nearest[half]
    if (!best || off < best.off) nearest[half] = { instant, off, turn: bearingOff(at.azimuthDegrees) }
  }
  const [morning, evening] = nearest
  if (!morning || !evening) return { instant: (morning ?? evening)?.instant ?? start, timeZone }
  // The sun moves at most a quarter of a degree a minute: closer than that, both halves reach the height.
  const alike = Math.abs(morning.off - evening.off) <= 0.25
  const chosen = (alike ? morning.turn <= evening.turn : morning.off < evening.off) ? morning : evening
  return { instant: chosen.instant, timeZone }
}

/** How often a page showing `{ kind: 'now' }` works the light out again: the sun moves a quarter of a degree in it. */
export const NOW_STEP_MS = 60_000

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']

/** The time on a place's clock at an instant, `HH:MM`, 24 hours. */
function clockAt(instant: number | Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(instant)
}

/** A compass direction in a word: "southwest". */
export const compassWord = (azimuthDegrees: number) =>
  COMPASS[Math.round((((azimuthDegrees % 360) + 360) % 360) / 45) % 8]

/** Where a sun stands, in words: "the sun is 13° up in the south". */
export function sunInWords({ azimuthDegrees, elevationDegrees }: StatedSun): string {
  const up = Math.round(elevationDegrees)
  const where = compassWord(azimuthDegrees)
  if (up > 0) return `the sun is ${up}° up in the ${where}`
  // The air lifts the sun's upper edge into sight until its centre is 0.83° under; civil twilight ends at 6° under.
  if (elevationDegrees > -0.83) return `the sun is on the horizon in the ${where}`
  if (elevationDegrees <= -6) return 'the sun is down'
  return azimuthDegrees < 180 ? 'twilight before sunrise' : 'twilight after sunset'
}

/** A sun and the moment it is of. */
export type PlacedSun = StatedSun & { moment: SiteMoment }

/**
 * The sun a choice stands for at a place, and its moment: the only place a choice becomes a sun, so the same place,
 * date and time give every page and picture the same one. `today` is this moment, `page` the page's own light.
 */
export function sunFor(
  sun: Exclude<ConditionsSun, { kind: 'page' }>,
  place: { lng: number; lat: number },
  today: Date,
): PlacedSun
export function sunFor(sun: ConditionsSun, place: { lng: number; lat: number }, today: Date, page: StatedSun): PlacedSun
export function sunFor(
  sun: ConditionsSun,
  place: { lng: number; lat: number },
  today: Date,
  page?: StatedSun,
): PlacedSun {
  if (sun.kind === 'page' || sun.kind === 'stated') {
    const { azimuthDegrees, elevationDegrees } =
      sun.kind === 'page' ? page! : STATED_SUNS[sun.id in STATED_SUNS ? sun.id : 'dusk']
    const placed = { azimuthDegrees, elevationDegrees }
    return { ...placed, moment: momentOfSun(placed, place, today) }
  }
  const moment =
    sun.kind === 'now'
      ? // From the instant and the place alone: no clock or time zone to read wrongly.
        { instant: today.getTime(), timeZone: siteZone(null, place) }
      : clockMoment(sun, place, today)
  return { ...sunOver(moment.instant, place), moment }
}

/** What a resolved light is at its place, in words: its clock, and where its sun stands. */
export function lightAt(light: PlacedSun): string {
  return `${clockAt(light.moment.instant, light.moment.timeZone)} there: ${sunInWords(light)}.`
}

/** The weather a stored value names, or clear; cloud as `pgmaps-environment` reads it (full but in clear weather). */
function weatherOf(conditions: Conditions): { weather: EngineWeather; cloudCover: number } {
  const weather = ENGINE_WEATHER.some((entry) => entry.id === conditions.weather) ? conditions.weather : 'clear'
  const cloud = Number.isFinite(conditions.cloudCover) ? conditions.cloudCover : ENVIRONMENT_FALLBACK.cloudCover
  return { weather, cloudCover: weather === 'clear' ? clamp01(cloud) : 1 }
}

/** The light the conditions stand for at a place: `today` is this moment, `page` the page's own light, given. */
export function resolveLight(
  conditions: Conditions,
  { place, today, page }: { place: { lng: number; lat: number }; today: Date; page: PageLight },
): ResolvedLight {
  const { weather, cloudCover } = weatherOf(conditions)
  const visibilityKm =
    Number.isFinite(conditions.visibilityKm) && conditions.visibilityKm > 0
      ? conditions.visibilityKm
      : ENVIRONMENT_FALLBACK.visibilityKm
  const ground = conditions.ground === 'snow' ? 'snow' : 'bare'
  const placed = sunFor(conditions.sun, place, today, page)
  const colours =
    conditions.sun.kind !== 'page'
      ? lightColours(placed.elevationDegrees, cloudCover)
      : cloudCover > 0
        ? lightColoursUnder(page, cloudCover)
        : { sunColour: page.sunColour, skyColour: page.skyColour }
  return { ...placed, ...colours, weather, cloudCover, visibilityKm, ground, nightLight: moonFor(placed) }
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
 * The plain `pgmaps-environment` for a resolved light, with what only the page decides: whether the engine may lift a
 * low sun (`sun: 'daylight'`), the wind, the look, the exposure and the forest light. All a still scene is sent.
 */
export function lightEnvironment(
  light: PlacedSun & Pick<ResolvedLight, 'weather' | 'cloudCover' | 'visibilityKm' | 'ground'>,
  place: { lng: number; lat: number },
  page: {
    sun?: EngineSun
    look?: EngineLook
    windMs?: number
    exposureStops?: number
    forestLight?: ForestLight
  } = {},
): EngineEnvironment {
  return environmentMessage(
    {
      ...page,
      moment: light.moment,
      sunPosition: light,
      sun: page.sun ?? 'true',
      ground: light.ground,
      weather: light.weather,
      cloudCover: light.cloudCover,
      visibilityKm: light.visibilityKm,
    },
    place,
  )
}

/**
 * The engine's environment for a live scene's light: `lightEnvironment` with the sun where the light says
 * (`sun: 'true'`: below the horizon it is dusk or night), and the light's colours, the snow on the trees and the moon
 * for an engine that takes them (the session sends each only to one that lists it).
 */
export function conditionsEnvironment(
  light: ResolvedLight,
  {
    place,
    renderer,
    ground = light.ground,
    look = 'photo',
    canopySnow,
    forestLight = NEUTRAL_FOREST_LIGHT,
    colourScale = 1,
  }: {
    place: { lng: number; lat: number }
    renderer: RendererId
    /** The page's ground, when its choice of light does not say (`Conditions.ground`). */
    ground?: 'bare' | 'snow'
    look?: EngineLook
    canopySnow?: number
    /** Optional material overrides in stops, sent only where supported. */
    forestLight?: ForestLight
    /**
     * How far the light's colours are taken for this engine, 0 (its own white light) to 1 (as resolved): an engine
     * whose own light already has some colour needs less.
     */
    colourScale?: number
  },
): EngineEnvironment {
  const environment = lightEnvironment({ ...light, ground }, place, {
    look,
    ...(renderer === 'pgmaps' ? {} : { forestLight: { ...forestLight } }),
  })
  const towards = (c: Rgb): Rgb => round(c.map((v) => 1 + (v - 1) * colourScale) as Rgb)
  // Below the horizon the sun's colour is black; the engine's own darkness takes over there.
  const sunColour = light.elevationDegrees > 0 ? towards(scaleToMax(light.sunColour)) : ([1, 1, 1] as Rgb)
  return {
    ...environment,
    sunColour,
    skyColour: towards(scaleToMax(light.skyColour)),
    // A sun a few degrees up is still plainly day: the engine holds its exposure as a camera would.
    exposure: 'auto',
    // The moon, for the engine to fade in as the sun goes down and to dim by the cloud.
    nightLight: { ...light.nightLight },
    ...(canopySnow === undefined ? {} : { canopySnow: clamp01(canopySnow) }),
  }
}

/** A colour with its brightest channel at 1: an engine takes a colour as a tint of its own light, not a dimming. */
function scaleToMax(c: Rgb): Rgb {
  const top = Math.max(...c)
  return top > 0 ? (c.map((v) => v / top) as Rgb) : [1, 1, 1]
}

/** A real calendar date, `YYYY-MM-DD`, or null. */
function storedDate(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const day = new Date(`${value}T00:00:00Z`)
  return Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== value ? null : value
}

/** A stored value read back: anything missing or of the wrong type is the default's. */
export function parseConditions(raw: unknown, fallback: Conditions): Conditions {
  const value = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const sun = value.sun as Record<string, unknown> | undefined
  const parsedSun: ConditionsSun =
    sun?.kind === 'clock' && typeof sun.time === 'string' && /^\d{1,2}:\d{2}$/.test(sun.time)
      ? {
          kind: 'clock',
          time: sun.time,
          ...(storedDate(sun.date) ? { date: storedDate(sun.date) } : {}),
          // One this browser does not know is read as the place's own (`siteZone`).
          ...(typeof sun.timeZone === 'string' && sun.timeZone ? { timeZone: sun.timeZone } : {}),
        }
      : sun?.kind === 'stated' && typeof sun.id === 'string' && sun.id in STATED_SUNS
        ? { kind: 'stated', id: sun.id as StatedSunId }
        : sun?.kind === 'page' || sun?.kind === 'now'
          ? { kind: sun.kind }
          : fallback.sun
  const weather = ENGINE_WEATHER.find((entry) => entry.id === value.weather)?.id ?? fallback.weather
  const ground = value.ground === 'snow' || value.ground === 'bare' ? value.ground : fallback.ground
  const number = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
  return {
    sun: parsedSun,
    weather,
    cloudCover: clamp01(number(value.cloudCover, fallback.cloudCover)),
    visibilityKm: Math.max(0.5, number(value.visibilityKm, fallback.visibilityKm)),
    ...(ground ? { ground } : {}),
  }
}

/** The key a control uses for a sun choice, and back. A clock's key is its time; `sunChosen` keeps its date. */
export function sunKey(sun: ConditionsSun): string {
  return sun.kind === 'page' || sun.kind === 'now'
    ? sun.kind
    : sun.kind === 'clock'
      ? `clock:${sun.time}`
      : `stated:${sun.id}`
}
export function sunFromKey(key: string): ConditionsSun {
  if (key.startsWith('clock:')) return { kind: 'clock', time: key.slice(6) }
  if (key.startsWith('stated:') && key.slice(7) in STATED_SUNS)
    return { kind: 'stated', id: key.slice(7) as StatedSunId }
  return { kind: key === 'now' ? 'now' : 'page' }
}

/** The sun a control's key names, chosen over `was`: one time of day for another keeps the date and the clock's zone. */
export function sunChosen(key: string, was: ConditionsSun): ConditionsSun {
  const next = sunFromKey(key)
  return next.kind === 'clock' && was.kind === 'clock' ? { ...was, time: next.time } : next
}
