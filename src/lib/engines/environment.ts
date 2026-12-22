/**
 * The light and weather an engine draws: the `pgmaps-environment` message (`docs/engine-live-scenes.md`, Light and
 * weather), and a place's clock. A date and time are a site's wall clock, read in its time zone (`siteTimeZone` unless
 * one is given), never this computer's (`clockMoment`). The message carries that day's offset, the UTC instant and the
 * sun, so every engine lights the same moment from the same direction. What the light is, is worked out in one place,
 * `resolveLight` (`conditions.ts`); this file only writes it down.
 *
 * The weather, cloud and visibility steps are shared: the road view's View options and the conditions control
 * (`conditions.ts`) offer the same ones. What a page lets the person choose, and its defaults and wording beyond these
 * steps, are the page's own (the road view's `EngineEnvironmentChoice`, `src/pages/dev-forestry/externalRenderers.ts`).
 *
 * DOM-free and network-free.
 */

import { sunPosition } from '@/lib/geo/solarPosition'

export type EngineWeather = 'clear' | 'overcast' | 'rain' | 'snow'

/** How the engine lights the scene: from the sun's true position, or kept to daylight (the engines' own look). */
export type EngineSun = 'true' | 'daylight'

export type EngineLook = 'via' | 'photo'

/**
 * Display-only material overrides an engine listing `forest-light-v1` takes: canopy and ground light in stops, and
 * the forest floor's sRGB albedo swatches, or null for the engine's own.
 */
export type ForestLight = {
  canopyEV: number
  groundEV: number
  floor: { litter: number; moss: number; cut: number } | null
}

/** The engine's own canopy, ground and floor: sent too, so a live environment update can clear prior overrides. */
export const NEUTRAL_FOREST_LIGHT: Readonly<ForestLight> = { canopyEV: 0, groundEV: 0, floor: null }

/** A visibility this far or farther means no haze at all: engines draw no aerial perspective. */
export const NO_HAZE_KM = 1000

/** What the message carries for a time, cloud or visibility a page gives malformed. */
export const ENVIRONMENT_FALLBACK = { time: '14:00', cloudCover: 0, visibilityKm: NO_HAZE_KM } as const

export const ENGINE_WEATHER: ReadonlyArray<{ id: EngineWeather; label: string }> = [
  { id: 'clear', label: 'Clear' },
  { id: 'overcast', label: 'Overcast' },
  { id: 'rain', label: 'Rain' },
  { id: 'snow', label: 'Snowing' },
]

/**
 * Cloud cover in clear weather, as oktas read it: none (the default), minimal (under 1/8), few (1–2/8), scattered
 * (3–4/8), broken (5–7/8).
 */
export const ENGINE_CLOUDS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: 'None (clear sky)' },
  { value: 0.08, label: 'Minimal' },
  { value: 0.2, label: 'Few' },
  { value: 0.45, label: 'Scattered' },
  { value: 0.75, label: 'Broken' },
]

/** How far the air lets one see. */
export const ENGINE_VISIBILITY: ReadonlyArray<{ value: number; label: string }> = [
  { value: NO_HAZE_KM, label: 'No haze' },
  { value: 100, label: 'Very clear, 100 km' },
  { value: 50, label: 'Clear, 50 km' },
  { value: 25, label: 'Light haze, 25 km' },
  { value: 10, label: 'Hazy, 10 km' },
  { value: 4, label: 'Smoke, 4 km' },
]

/**
 * The clock a B.C. site keeps, from its place. A coarse screen of the boundaries, not a survey of them: the Peace and
 * Northern Rockies (Dawson Creek, Fort St. John, Chetwynd, Tumbler Ridge, Fort Nelson) and Creston keep Mountain
 * standard time all year, the East Kootenay (Golden, Invermere, Cranbrook, Fernie) keeps Mountain, and the rest
 * Pacific; Mackenzie, McBride, Kaslo and Nelson stay Pacific. A page can override it.
 */
export function siteTimeZone(place: { lng: number; lat: number }): string {
  const { lng, lat } = place
  if ((lat >= 54.8 && lng >= -122.2) || (lat >= 57 && lng >= -125)) return 'America/Dawson_Creek'
  if (lat < 49.35 && lng >= -116.75 && lng <= -116.3) return 'America/Dawson_Creek' // Creston
  if (lat < 52.5 && (lng >= -116.7 || (lat >= 50.8 && lng >= -117.6))) return 'America/Edmonton'
  return 'America/Vancouver'
}

export type EngineEnvironment = {
  type: 'pgmaps-environment'
  /**
   * ISO 8601 at the site's offset, e.g. `2026-07-15T14:00:00-07:00`. An engine takes the year from it, and one with a
   * sky clock of its own starts there and nudges it to `sunPosition`, so it always names a moment whose sun stands
   * near that one (`momentOfSun`, `conditions.ts`).
   */
  dateTime: string
  /** The same instant in UTC, e.g. `2026-07-15T21:00:00.000Z`. */
  utc: string
  /** The site's IANA time zone the date and time were read in. */
  timeZone: string
  latitude: number
  longitude: number
  sun: EngineSun
  /**
   * Where the light comes from: the sun at that instant and place (`sunPosition`, NOAA's equations), or one placed by
   * hand. Worked out once by the page so that every engine lights the same moment from the same direction:
   * threejs-sky's own ephemeris put it 0.25° lower and 0.7° round.
   */
  sunPosition: { elevationDegrees: number; azimuthDegrees: number }
  ground: 'bare' | 'snow'
  weather: EngineWeather
  /**
   * Share of the sky under cloud, 0–1: the choice in clear weather, 1 in overcast, rain or snow. Engines draw this
   * much cloud whatever their own weather presets say, so two renderers can be compared under one sky.
   */
  cloudCover: number
  /**
   * Meteorological visibility, km: engines fade distance with Koschmieder's law (contrast 2% at this range,
   * extinction 3.912 / visibility), so the haze over a far slope is the same in every renderer. `NO_HAZE_KM` (1000)
   * or more: no haze at all.
   */
  visibilityKm: number
  /**
   * Wind over water, m/s. Engines shade water with Fresnel F0 ≈ 0.02 and Cox–Munk roughness
   * (σ² ≈ 0.003 + 0.00512 · wind): 0 a mirror, a few m/s a ripple.
   */
  windMs: number
  exposureStops?: number
  forestLight?: ForestLight
  /**
   * `via`: the convention of the consultants' renders (dark olive canopy ≈ #2a3a2a, crisp mirror lakes, haze only
   * past 8–10 km, a cloudless gradient sky). `photo`: a photograph's look (haze from `visibilityKm`, blue-grey far
   * forest, wind-rippled water reflecting the sky). Display only.
   */
  look: EngineLook
  /**
   * Snow lying on the trees' crowns, 0 none to 1 heavy. Sent only to an engine listing `canopy-snow-v1`
   * (`docs/engine-live-scenes.md`, Light and weather); never set by `environmentMessage`.
   */
  canopySnow?: number
  /** Linear red, green, blue the sun's light is multiplied by, [1, 1, 1] the engine's own. `light-colour-v1`. */
  sunColour?: [number, number, number]
  /** The same for the sky's light. `light-colour-v1`. */
  skyColour?: [number, number, number]
  /**
   * `'auto'`: the engine keeps a daylit picture readable down to the horizon, as a camera's exposure would, then lets
   * dusk and night fall dark. Sent only to an engine listing `auto-exposure-v1`; never set by `environmentMessage`.
   */
  exposure?: 'auto'
  /**
   * The moon: a dim, cool light that takes over as the sun goes down, from this place in the sky; `strength` 1 a full
   * moon on a clear night (the engine dims it by `cloudCover`). Sent only to an engine listing `night-light-v1`; never
   * set by `environmentMessage`.
   */
  nightLight?: { elevationDegrees: number; azimuthDegrees: number; strength: number }
  /**
   * The stars up, five numbers each: the way to it in the package's frame (east, north, up), its brightness (0 to 1) and
   * how warm its colour is (0 blue, 1 orange). The engine brings them out as daylight goes and hides them behind cloud.
   * Sent only to an engine listing `sky-stars-v1`; never set by `environmentMessage`.
   */
  stars?: Float32Array
}

/** One instant, and the time zone it is read in: what the message's `dateTime`, `utc` and `timeZone` say. */
export type SiteMoment = {
  /** Milliseconds since 1970, UTC. */
  instant: number
  /** IANA time zone. */
  timeZone: string
}

/** A light a page has resolved (`resolveLight`, `conditions.ts`), in the message's own terms. */
export type EnvironmentRequest = {
  moment: SiteMoment
  sunPosition: { elevationDegrees: number; azimuthDegrees: number }
  sun: EngineSun
  ground: 'bare' | 'snow'
  weather: EngineWeather
  cloudCover: number
  visibilityKm: number
  windMs?: number
  look?: EngineLook
  /** Stops, as the page resolved them; absent sends none. */
  exposureStops?: number
  /** Sent as given; absent sends none. */
  forestLight?: ForestLight
}

const pad = (value: number) => String(Math.trunc(Math.abs(value))).padStart(2, '0')

/** `YYYY-MM-DD` of a date in this computer's time zone, or in `timeZone` when given. */
export function localDate(date: Date, timeZone?: string): string {
  if (!timeZone) return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  )
  return `${parts.year}-${parts.month}-${parts.day}`
}

/** Minutes a time zone is ahead of UTC at an instant (negative west of Greenwich). */
function zoneOffsetMinutes(timeZone: string, instant: number): number {
  const name =
    new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
      .formatToParts(instant)
      .find((part) => part.type === 'timeZoneName')?.value ?? 'GMT'
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name)
  return match ? (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : 0
}

const knownZone = (timeZone: string | null | undefined): timeZone is string => {
  if (!timeZone) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone })
    return true
  } catch {
    return false
  }
}

/** The zone a site's clock is read in: the one given when this browser knows it, else the place's (`siteTimeZone`). */
export function siteZone(timeZone: string | null | undefined, place: { lng: number; lat: number }): string {
  return knownZone(timeZone) ? timeZone : siteTimeZone(place)
}

/** A place as the message carries it, to about a metre: the sun is worked out there too. */
export const roundedPlace = (place: { lng: number; lat: number }) => ({
  lng: Math.round(place.lng * 1e5) / 1e5,
  lat: Math.round(place.lat * 1e5) / 1e5,
})

/** Where the sun is at an instant over a place, to a hundredth of a degree, as the message carries it. */
export function sunOver(instant: number, place: { lng: number; lat: number }) {
  const sun = sunPosition(instant, roundedPlace(place))
  return {
    elevationDegrees: Math.round(sun.elevationDegrees * 100) / 100,
    azimuthDegrees: Math.round(sun.azimuthDegrees * 100) / 100,
  }
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME = /^(\d{1,2}):(\d{2})$/

/**
 * The moment a date and time on a site's clock name. They are the site's wall clock, read in the site's time zone
 * (the one given, else `siteTimeZone`), never this computer's: the same entry on two computers is the same instant.
 * A malformed date or time falls back to today at the site and the fallback time (`ENVIRONMENT_FALLBACK`); in a
 * spring-forward gap the clock reads an hour on.
 */
export function clockMoment(
  clock: { date?: string | null; time: string; timeZone?: string | null },
  place: { lng: number; lat: number },
  today: Date,
): SiteMoment {
  const timeZone = siteZone(clock.timeZone, place)
  const dateMatch = DATE.exec(clock.date ?? '') ?? DATE.exec(localDate(today, timeZone))!
  const timeMatch = TIME.exec(clock.time) ?? TIME.exec(ENVIRONMENT_FALLBACK.time)!
  const [year, month, day] = [Number(dateMatch[1]), Number(dateMatch[2]), Number(dateMatch[3])]
  const [hours, minutes] = [Math.min(23, Number(timeMatch[1])), Math.min(59, Number(timeMatch[2]))]
  // The wall clock as if it were UTC, less the zone's offset; checked again at the result for a change of offset.
  const wall = Date.UTC(year, month - 1, day, hours, minutes)
  let instant = wall - zoneOffsetMinutes(timeZone, wall) * 60_000
  instant = wall - zoneOffsetMinutes(timeZone, instant) * 60_000
  return { instant, timeZone }
}

/** The environment message for a resolved light at a place, with the moment's offset on the site's clock and its UTC instant. */
export function environmentMessage(
  request: EnvironmentRequest,
  place: { lng: number; lat: number },
): EngineEnvironment {
  const { exposureStops, forestLight, moment, sunPosition: sun } = request
  // To the second, as `dateTime` says it, so that it and `utc` are one instant.
  const instant = Math.floor(moment.instant / 1000) * 1000
  const offset = zoneOffsetMinutes(moment.timeZone, instant)
  const shown = new Date(instant + offset * 60_000)
  const sign = offset < 0 ? '-' : '+'
  const at = roundedPlace(place)
  return {
    type: 'pgmaps-environment',
    dateTime: `${shown.getUTCFullYear()}-${pad(shown.getUTCMonth() + 1)}-${pad(shown.getUTCDate())}T${pad(shown.getUTCHours())}:${pad(shown.getUTCMinutes())}:${pad(shown.getUTCSeconds())}${sign}${pad(offset / 60)}:${pad(offset % 60)}`,
    utc: new Date(instant).toISOString(),
    timeZone: moment.timeZone,
    latitude: at.lat,
    longitude: at.lng,
    sun: request.sun === 'daylight' ? 'daylight' : 'true',
    sunPosition: { elevationDegrees: sun.elevationDegrees, azimuthDegrees: sun.azimuthDegrees },
    ground: request.ground === 'snow' ? 'snow' : 'bare',
    weather: ENGINE_WEATHER.some((entry) => entry.id === request.weather) ? request.weather : 'clear',
    cloudCover:
      request.weather !== 'clear' && ENGINE_WEATHER.some((entry) => entry.id === request.weather)
        ? 1
        : Number.isFinite(request.cloudCover)
          ? Math.min(1, Math.max(0, request.cloudCover))
          : ENVIRONMENT_FALLBACK.cloudCover,
    windMs: Number.isFinite(request.windMs) ? Math.min(20, Math.max(0, request.windMs!)) : 0,
    ...(exposureStops === undefined ? {} : { exposureStops }),
    ...(forestLight === undefined ? {} : { forestLight }),
    look: request.look === 'photo' ? 'photo' : 'via',
    visibilityKm:
      Number.isFinite(request.visibilityKm) && request.visibilityKm > 0
        ? request.visibilityKm >= NO_HAZE_KM
          ? NO_HAZE_KM
          : Math.min(200, Math.max(0.5, request.visibilityKm))
        : ENVIRONMENT_FALLBACK.visibilityKm,
  }
}
