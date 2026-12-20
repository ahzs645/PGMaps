/**
 * The options a map offers its reader, in one typed record with defaults: units, bearing reference,
 * contours and the terrain analysis drawn from the DEM with its filter values. The coordinate format
 * is not here: every map shares one, in the app-wide store (`map-coordinate-format.ts`), and
 * `MapOptionsPanel` reads and writes that. A page opts in through `useMapOptions` (kept in this
 * browser) and shows them with `MapOptionsPanel`; the phone app can read the same record. No DOM or
 * network access (`docs/map-options.md`).
 */

import type { BearingReference } from '@pgmaps/geo-toolkit/calculations/bearings'
import { DEFAULT_LOCALE } from '@pgmaps/geo-toolkit/format'
import {
  ASPECT_SECTORS,
  DEFAULT_TERRAIN_ANALYSIS_FILTER,
  type AspectSector,
  type TerrainAnalysisKind,
} from '@pgmaps/geo-toolkit/terrain/analysis'
import {
  DEFAULT_TEMPERATURE_DISPLAY,
  isTemperatureDisplay,
  TEMPERATURE_DISPLAYS,
  type TemperatureDisplay,
  type UnitSystem,
} from '../weather/forecastUnits'

// The toolkit's own types, so a page hands these options to its bearings and terrain analysis as they are.
// Imported from the modules, not the `/terrain` entry, whose DEM tile loader needs a browser.
export type { AspectSector, BearingReference, TerrainAnalysisKind }
export { ASPECT_SECTORS }
// The temperature choice and the unit system are defined beside the weather maths, which PGMaps Field
// reads without the toolkit; the record holds them like any other option.
export type { TemperatureDisplay, UnitSystem }
export { TEMPERATURE_DISPLAYS }

export interface MapOptions {
  units: UnitSystem
  bearingReference: BearingReference
  contours: boolean
  /** `null` draws no terrain analysis. */
  terrainAnalysis: TerrainAnalysisKind | null
  /** 0 to 1. */
  terrainOpacity: number
  /** Metres, whatever `units` shows. */
  minElevation: number
  maxElevation: number
  /** Degrees from level. */
  minSlope: number
  maxSlope: number
  /** In compass order, no repeats; empty matches no aspect. */
  aspects: AspectSector[]
  /**
   * The time of day the shading is drawn for, in whole minutes after local midnight (0 to 1439), always on
   * today's date (`shadeInstant`); `null` follows the present time. Never a date: a chosen time must not keep
   * the sun of the day it was chosen.
   */
  shadeMinutes: number | null
  /** Whether weather readouts lead with the air temperature or the apparent ("feels like") one. */
  temperatureDisplay: TemperatureDisplay
}

export const UNIT_SYSTEMS: readonly UnitSystem[] = ['metric', 'imperial']
export const BEARING_REFERENCES: readonly BearingReference[] = ['true', 'magnetic']
// A record over the toolkit's union, so a kind it adds or drops fails to compile here.
const KINDS: Record<TerrainAnalysisKind, true> = {
  slope: true,
  aspect: true,
  elevation: true,
  flat: true,
  custom: true,
  shade: true,
}
/** The terrain analysis kinds, in the order a panel offers them. */
export const TERRAIN_ANALYSIS_KINDS = Object.keys(KINDS) as readonly TerrainAnalysisKind[]

/** The elevations a stored band may hold, in metres: below the Dead Sea's shore to above Everest. */
export const ELEVATION_LIMITS = { min: -500, max: 9000 } as const
/** The slope a stored range may hold, in degrees. */
export const SLOPE_LIMITS = { min: 0, max: 90 } as const
/** Minutes in a day: `shadeMinutes` runs from 0 to one less than this. */
export const MINUTES_PER_DAY = 24 * 60

const FILTER = DEFAULT_TERRAIN_ANALYSIS_FILTER

/** The filter values are the toolkit's defaults (`DEFAULT_TERRAIN_ANALYSIS_FILTER`), so the two never drift. */
export const DEFAULT_MAP_OPTIONS: Readonly<MapOptions> = Object.freeze<MapOptions>({
  units: 'metric',
  bearingReference: 'true',
  contours: true,
  terrainAnalysis: null,
  terrainOpacity: 0.6,
  minElevation: FILTER.minElevation,
  maxElevation: FILTER.maxElevation,
  minSlope: FILTER.minSlope,
  maxSlope: FILTER.maxSlope,
  aspects: [...FILTER.aspects],
  shadeMinutes: null,
  temperatureDisplay: DEFAULT_TEMPERATURE_DISPLAY,
})

const oneOf =
  <T extends string>(values: readonly T[]) =>
  (value: unknown): value is T =>
    typeof value === 'string' && (values as readonly string[]).includes(value)

const isUnitSystem = oneOf(UNIT_SYSTEMS)
const isBearingReference = oneOf(BEARING_REFERENCES)
export const isTerrainAnalysisKind = oneOf(TERRAIN_ANALYSIS_KINDS)
export const isAspectSector = oneOf(ASPECT_SECTORS)

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** A record, or the JSON text of one; anything else reads as empty. */
function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') {
    try {
      return asRecord(JSON.parse(value))
    } catch {
      return {}
    }
  }
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

/** Valid sectors in compass order, each once; `null` when `value` is not a list. */
function readAspects(value: unknown): AspectSector[] | null {
  if (!Array.isArray(value)) return null
  const chosen = new Set(value.filter(isAspectSector))
  return ASPECT_SECTORS.filter((sector) => chosen.has(sector))
}

/** A range kept inside `limits`, its ends swapped when given the wrong way round. */
function readRange(
  min: unknown,
  max: unknown,
  fallback: readonly [number, number],
  limits: { min: number; max: number },
): [number, number] {
  const low = clamp(finite(min) ? min : fallback[0], limits.min, limits.max)
  const high = clamp(finite(max) ? max : fallback[1], limits.min, limits.max)
  return low <= high ? [low, high] : [high, low]
}

/**
 * Reads options from anything: a stored record, its JSON text, a page's partial defaults or
 * nothing. A field that is missing or not valid takes its value from `defaults`; numbers are held
 * to their limits, a range given high-to-low is swapped, and aspects are deduplicated into compass
 * order. Never throws.
 */
export function parseMapOptions(value: unknown, defaults: Readonly<MapOptions> = DEFAULT_MAP_OPTIONS): MapOptions {
  const record = asRecord(value)
  const base = defaults === DEFAULT_MAP_OPTIONS ? DEFAULT_MAP_OPTIONS : parseMapOptions(defaults)
  const [minElevation, maxElevation] = readRange(
    record.minElevation,
    record.maxElevation,
    [base.minElevation, base.maxElevation],
    ELEVATION_LIMITS,
  )
  const [minSlope, maxSlope] = readRange(record.minSlope, record.maxSlope, [base.minSlope, base.maxSlope], SLOPE_LIMITS)
  const terrainAnalysis =
    record.terrainAnalysis === null || isTerrainAnalysisKind(record.terrainAnalysis)
      ? record.terrainAnalysis
      : base.terrainAnalysis
  return {
    units: isUnitSystem(record.units) ? record.units : base.units,
    bearingReference: isBearingReference(record.bearingReference) ? record.bearingReference : base.bearingReference,
    contours: typeof record.contours === 'boolean' ? record.contours : base.contours,
    terrainAnalysis,
    terrainOpacity: finite(record.terrainOpacity) ? clamp(record.terrainOpacity, 0, 1) : base.terrainOpacity,
    minElevation,
    maxElevation,
    minSlope,
    maxSlope,
    aspects: readAspects(record.aspects) ?? [...base.aspects],
    // An older stored `shadeTime` (a whole date) is not read: it would keep that day's sun.
    shadeMinutes:
      record.shadeMinutes === null
        ? null
        : finite(record.shadeMinutes)
          ? clamp(Math.round(record.shadeMinutes), 0, MINUTES_PER_DAY - 1)
          : base.shadeMinutes,
    temperatureDisplay: isTemperatureDisplay(record.temperatureDisplay)
      ? record.temperatureDisplay
      : base.temperatureDisplay,
  }
}

/** JSON text `parseMapOptions` reads back to the same options. */
export function serializeMapOptions(options: MapOptions): string {
  return JSON.stringify(parseMapOptions(options))
}

/**
 * The moment the shading is drawn for: `now` itself while it follows the present, else today's date (in the
 * time zone `now` is read in, the browser's) at `shadeMinutes`. The minutes are the viewer's local time, as
 * the panel shows them.
 */
export function shadeInstant(options: Pick<MapOptions, 'shadeMinutes'>, now: Date): Date {
  const minutes = options.shadeMinutes
  if (minutes === null) return new Date(now.getTime())
  const instant = new Date(now.getTime())
  instant.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0)
  return instant
}

/** The kinds that read each filter value, so a panel shows only the inputs the chosen kind uses. */
export function terrainKindUses(kind: TerrainAnalysisKind | null): {
  elevation: boolean
  slope: boolean
  aspects: boolean
  time: boolean
} {
  return {
    elevation: kind === 'elevation' || kind === 'custom',
    slope: kind === 'custom',
    aspects: kind === 'aspect' || kind === 'custom',
    time: kind === 'shade',
  }
}

export const METRES_PER_FOOT = 0.3048
export const METRES_PER_MILE = 1609.344

const whole = (value: number) => value.toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: 0 })
const tenths = (value: number) =>
  value.toLocaleString(DEFAULT_LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** `1,250 m` or `4,101 ft`. */
export function formatElevation(metres: number, units: UnitSystem): string {
  if (!Number.isFinite(metres)) return ''
  return units === 'imperial' ? `${whole(metres / METRES_PER_FOOT)} ft` : `${whole(metres)} m`
}

/** Metres below a kilometre and kilometres above; feet below a tenth of a mile and miles above. */
export function formatDistance(metres: number, units: UnitSystem): string {
  if (!Number.isFinite(metres)) return ''
  if (units === 'imperial') {
    const miles = metres / METRES_PER_MILE
    return Math.abs(miles) >= 0.1 ? `${tenths(miles)} mi` : `${whole(metres / METRES_PER_FOOT)} ft`
  }
  return Math.abs(metres) >= 1000 ? `${tenths(metres / 1000)} km` : `${whole(metres)} m`
}
