/**
 * Temperature display, unit conversions and the apparent ("feels like") temperature, shared by the web
 * weather page, the map options and PGMaps Field. Pure: no DOM, no network, no toolkit import, so Field
 * reaches it through `@/lib/...` on Hermes.
 */

/** Which temperature a weather readout leads with: the air's, or the apparent ("feels like") one. */
export type TemperatureDisplay = 'air' | 'feels-like'

export const TEMPERATURE_DISPLAYS: readonly TemperatureDisplay[] = ['air', 'feels-like']
export const DEFAULT_TEMPERATURE_DISPLAY: TemperatureDisplay = 'air'

export const TEMPERATURE_DISPLAY_LABELS: Readonly<Record<TemperatureDisplay, string>> = {
  air: 'Air',
  'feels-like': 'Feels like',
}

export function isTemperatureDisplay(value: unknown): value is TemperatureDisplay {
  return value === 'air' || value === 'feels-like'
}

/** A stored value, or `undefined` when it is not one (so the caller's default stands). */
export function readTemperatureDisplay(value: unknown): TemperatureDisplay | undefined {
  return isTemperatureDisplay(value) ? value : undefined
}

// Conversions. Every forecast value is kept in the unit its source gives and converted only to be shown.
export const KMH_PER_MS = 3.6
export const MM_PER_INCH = 25.4
const METRES_PER_FOOT = 0.3048

export const celsiusToFahrenheit = (celsius: number) => (celsius * 9) / 5 + 32
export const msToKmh = (ms: number) => ms * KMH_PER_MS
export const kmhToMph = (kmh: number) => kmh / 1.609344
export const mmToInches = (mm: number) => mm / MM_PER_INCH
export const metresToFeet = (metres: number) => metres / METRES_PER_FOOT
/** RAQDPS gives PM2.5 as a mass concentration in kg/m³; air quality is read in µg/m³. */
export const kgPerM3ToMicrograms = (kgPerM3: number) => kgPerM3 * 1e9

/**
 * The air's water vapour pressure in hPa from its temperature (°C) and relative humidity (%), by the
 * Magnus form with Bolton's constants (Bolton 1980, "The computation of equivalent potential temperature",
 * Monthly Weather Review 108: 1046–1053, eq. 10).
 */
export function vapourPressureHpa(airC: number, humidityPercent: number): number {
  return (humidityPercent / 100) * 6.112 * Math.exp((17.67 * airC) / (airC + 243.5))
}

/** The wind chill formula holds at or below this air temperature (°C)… */
export const WIND_CHILL_MAX_C = 10
/** …and at or above this 10 m wind speed (km/h). */
export const WIND_CHILL_MIN_KMH = 4.8
/** Humidex is used at or above this air temperature (°C). */
export const HUMIDEX_MIN_C = 20

/**
 * The wind chill index (°C) of ECCC and the US National Weather Service since 2001 (Osczevski and
 * Bluestein 2005, "The new wind chill equivalent temperature chart", Bulletin of the American
 * Meteorological Society 86: 1453–1458): 13.12 + 0.6215 T − 11.37 V^0.16 + 0.3965 T V^0.16, with T the
 * air temperature in °C and V the 10 m wind in km/h. `null` outside the range it was fitted for.
 */
export function windChill(airC: number, windKmh: number): number | null {
  if (!Number.isFinite(airC) || !Number.isFinite(windKmh)) return null
  if (airC > WIND_CHILL_MAX_C || windKmh < WIND_CHILL_MIN_KMH) return null
  const v = windKmh ** 0.16
  return 13.12 + 0.6215 * airC - 11.37 * v + 0.3965 * airC * v
}

/**
 * Humidex (Masterton and Richardson 1979, "Humidex: a method of quantifying human discomfort due to
 * excessive heat and humidity", Environment Canada CLI 1-79): T + 5/9 (e − 10), with e the vapour
 * pressure in hPa. `null` below `HUMIDEX_MIN_C` or with no humidity.
 */
export function humidex(airC: number, humidityPercent: number): number | null {
  if (!Number.isFinite(airC) || !Number.isFinite(humidityPercent) || airC < HUMIDEX_MIN_C) return null
  const e = vapourPressureHpa(airC, Math.min(100, Math.max(0, humidityPercent)))
  return airC + (5 / 9) * (e - 10)
}

/**
 * The apparent temperature as ECCC reports it: the wind chill in the cold, humidex in the heat, and the
 * air temperature between. Open-Meteo's own `apparent_temperature` uses another formula (Steadman's),
 * so the two can differ by a few degrees; a readout that has Open-Meteo's shows that one and uses this
 * only where a model gives none.
 */
export function apparentTemperature({
  airC,
  windKmh,
  humidityPercent,
}: {
  airC: number
  windKmh?: number | null
  humidityPercent?: number | null
}): number | null {
  if (!Number.isFinite(airC)) return null
  if (windKmh != null) {
    const chill = windChill(airC, windKmh)
    if (chill !== null) return chill
  }
  if (humidityPercent != null) {
    const heat = humidex(airC, humidityPercent)
    if (heat !== null) return Math.max(airC, heat)
  }
  return airC
}

/** The map options' unit system (`MapOptions.units`), defined here so Field can read it without the toolkit. */
export type UnitSystem = 'metric' | 'imperial'

const round = (value: number, digits = 0) => {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

/** `-4°C` / `25°F`; an empty string for no value. */
export function formatTemperature(celsius: number | null | undefined, units: UnitSystem = 'metric'): string {
  if (celsius == null || !Number.isFinite(celsius)) return ''
  const value = units === 'imperial' ? celsiusToFahrenheit(celsius) : celsius
  // `Math.round(-0.4)` is -0, which prints as "0" but reads "-0" in some engines' toLocaleString.
  return `${round(value) || 0}°${units === 'imperial' ? 'F' : 'C'}`
}

/** `18 km/h` / `11 mph`, from km/h. */
export function formatWind(kmh: number | null | undefined, units: UnitSystem = 'metric'): string {
  if (kmh == null || !Number.isFinite(kmh)) return ''
  return units === 'imperial' ? `${round(kmhToMph(kmh))} mph` : `${round(kmh)} km/h`
}

/** `4.2 mm` / `0.17 in`, from mm of water. */
export function formatPrecipitation(mm: number | null | undefined, units: UnitSystem = 'metric'): string {
  if (mm == null || !Number.isFinite(mm)) return ''
  return units === 'imperial' ? `${round(mmToInches(mm), 2)} in` : `${round(mm, 1)} mm`
}

/** `12 cm` / `4.7 in`, from cm of snow. */
export function formatSnowfall(cm: number | null | undefined, units: UnitSystem = 'metric'): string {
  if (cm == null || !Number.isFinite(cm)) return ''
  return units === 'imperial' ? `${round((cm * 10) / MM_PER_INCH, 1)} in` : `${round(cm, 1)} cm`
}

/** `1,450 m` / `4,757 ft`, from metres. */
export function formatHeight(metres: number | null | undefined, units: UnitSystem = 'metric'): string {
  if (metres == null || !Number.isFinite(metres)) return ''
  const value = round(units === 'imperial' ? metresToFeet(metres) : metres)
  return `${value.toLocaleString('en-CA')} ${units === 'imperial' ? 'ft' : 'm'}`
}
