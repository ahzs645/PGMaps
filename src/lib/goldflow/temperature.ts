/**
 * How thick water is at a temperature, and a study's record of its creek's. Colder water is thicker, so fine gold sinks
 * more slowly and is moved by a different pull. Nothing else is changed by it: the water's own depth, speed and pull,
 * the stirring of the gravel and the grains' weight in water stay as they were, and there is no ice.
 * Free of DOM access.
 *
 * - Viscosity at one atmosphere: IAPWS SR6-08(2011), equation 7.
 * - Density: Kell (1975), doi:10.1021/je60064a005.
 */
import { VISCOSITY } from './water'

/** What the runs use unless told otherwise: goldflow's round 10⁻⁶ m²/s, which water has near 20 °C. */
export const USUAL_CELSIUS = 20
/** The range asked for on the page. */
export const CELSIUS = [0, 30] as const

const TERMS = [
  [280.68, -1.9],
  [511.45, -7.7],
  [61.131, -19.6],
  [0.45903, -40],
] as const

const densityAt = (celsius: number) =>
  (999.83952 +
    celsius *
      (16.945176 +
        celsius * (-7.9870401e-3 + celsius * (-46.170461e-6 + celsius * (105.56302e-9 - celsius * 280.54253e-12))))) /
  (1 + 16.87985e-3 * celsius)

/** Kinematic viscosity of fresh water, m²/s. */
export function viscosityAt(celsius: number): number {
  // The formula gives 1.0034e-6 here. The round figure keeps runs the same as those goldflow publishes.
  if (celsius === USUAL_CELSIUS) return VISCOSITY
  const warmth = (celsius + 273.15) / 300
  return (1e-6 * TERMS.reduce((sum, [size, power]) => sum + size * warmth ** power, 0)) / densityAt(celsius)
}

/** Daily means from a logger, carried to other years by the day of the year. */
export interface TemperatureRecord {
  /** Where and when it was measured, in a few words. */
  label: string
  /** °C by month and day, `MM-DD`. */
  byDay: ReadonlyMap<string, number>
}

/** The record's temperature for each date, or null when it lacks any of them. */
export function temperaturesFor(record: TemperatureRecord | null, dates: readonly string[]): number[] | null {
  if (!record) return null
  const found = dates.map((date) => record.byDay.get(date.slice(5)) ?? NaN)
  return found.every(Number.isFinite) ? found : null
}
