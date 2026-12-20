/**
 * The BC Wildfire Service fuel type of one VRI polygon: Perrakis et al. (2018)'s fuel typing as coded in
 * `bcwft2018.py` (BC_CFFBPS_FuelTyping_Tool, Gregory A. Greene, Apache License 2.0), whose decision tree
 * `tree/` holds line for line. `getFuelType`'s wrapper: the season, the inventory's checks, and the tool's
 * error codes, ported to TypeScript. DOM and network free.
 */
import { PythonRaised, treeState, type FuelTypingInput, type Season } from './rules'
import { decisionTree } from './tree/decisionTree'

export type { FuelTypingInput, Season } from './rules'

export interface FuelTypeResult {
  /** A Canadian FBP System fuel type (`C-3`, `M-2`, `O-1b`, `S-1`…), `N` non-fuel or `W` water; null on an error. */
  fuelType: string | null
  /** M-1/M-2: percent conifer; M-3: percent dead fir. Null for the rest. */
  modifier: number | null
  /** The line of `bcwft2018.py` the answer comes from (the tool's `BCWFT_rowRef`). */
  rowRef: number | null
  /** The tool's error code (`VegForestNoBurn_Species-ERROR`, `NoneTypeReturn-ERROR`, `FuelTyping-Error`) and why. */
  error: string | null
  /** Fields a comparison on the way found missing: the answer was reached without them. */
  missing: string[]
}

export interface FuelTypingOptions {
  /** `growing` (green-up, deciduous leaves out) or `dormant` (leafless, cured grass). */
  season: Season
  /** The year the harvest and disturbance lags count to; the tool uses the current year. */
  asOfYear: number
}

const fail = (error: string, missing: string[] = []): FuelTypeResult => ({
  fuelType: null,
  modifier: null,
  rowRef: null,
  error,
  missing,
})

export function fuelTypeOf(input: FuelTypingInput, { season, asOfYear }: FuelTypingOptions): FuelTypeResult {
  // `verifyInputs` raises unless both are strings; the tool then records `FuelTyping-Error`.
  if (input.BEC_ZONE_CODE === null || input.BEC_SUBZONE === null)
    return fail('FuelTyping-Error: BEC zone or subzone missing')
  const state = treeState(input, season, asOfYear)
  try {
    const result = decisionTree(state)
    const missing = [...state.missing].sort()
    if (!result) return fail('NoneTypeReturn-ERROR: no rule matched', missing)
    if (/-ERROR$/.test(result.fuelType)) return { ...fail(result.fuelType, missing), rowRef: result.rowRef }
    return { ...result, error: null, missing }
  } catch (error) {
    if (error instanceof PythonRaised) return fail(`FuelTyping-Error: ${error.message}`, [...state.missing].sort())
    throw error
  }
}
