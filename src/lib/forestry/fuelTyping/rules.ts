/**
 * What the generated decision tree (`tree/`) reads: the stand's derived values and the few Python operations
 * it uses, written so the tree's TypeScript means what its Python means.
 *
 * Ported from `bcwft2018.py` (`FuelTyping`'s lists and its `isVegetated` … `checkDomConifers` methods) of
 * BC_CFFBPS_FuelTyping_Tool, Copyright Gregory A. Greene, Apache License 2.0
 * (https://github.com/gagreene/BC_CFFBPS_FuelTyping_Tool, commit 5cd2ea9). Changes: translated to
 * TypeScript; the current year is an argument rather than the clock; a missing value is `null` throughout
 * (see `lt` and `NOTICE.md`). DOM and network free.
 */

export type Season = 'growing' | 'dormant'

/** The VRI rank-1 attributes the tree reads, under their VRI names. Missing is `null`. */
export interface FuelTypingInput {
  COAST_INTERIOR_CD: string | null
  BCLCS_LEVEL_1: string | null
  BCLCS_LEVEL_2: string | null
  BCLCS_LEVEL_3: string | null
  BCLCS_LEVEL_4: string | null
  BCLCS_LEVEL_5: string | null
  BEC_ZONE_CODE: string | null
  BEC_SUBZONE: string | null
  EARLIEST_NONLOGGING_DIST_TYPE: string | null
  /** Year of `EARLIEST_NONLOGGING_DIST_DATE`. */
  EARLIEST_NONLOGGING_DIST_YEAR: number | null
  /** Year of `HARVEST_DATE`. */
  HARVEST_YEAR: number | null
  CROWN_CLOSURE: number | null
  PROJ_HEIGHT_1: number | null
  PROJ_AGE_1: number | null
  VRI_LIVE_STEMS_PER_HA: number | null
  VRI_DEAD_STEMS_PER_HA: number | null
  STAND_PERCENTAGE_DEAD: number | null
  INVENTORY_STANDARD_CD: string | null
  NON_PRODUCTIVE_CD: number | null
  LAND_COVER_CLASS_CD_1: string | null
  SPECIES_CD_1: string | null
  SPECIES_PCT_1: number | null
  SPECIES_CD_2: string | null
  SPECIES_PCT_2: number | null
  SPECIES_CD_3: string | null
  SPECIES_PCT_3: number | null
  SPECIES_CD_4: string | null
  SPECIES_PCT_4: number | null
  SPECIES_CD_5: string | null
  SPECIES_PCT_5: number | null
  SPECIES_CD_6: string | null
  SPECIES_PCT_6: number | null
}

/** The input plus what `getFuelType` derives before it walks the tree, under the Python's names. */
export interface TreeState extends FuelTypingInput {
  season: Season
  is_vegetated: boolean | null
  is_forested: boolean | null
  is_logged: boolean
  is_burned: boolean
  harv_lag: number | null
  dist_lag: number | null
  pct_cnfr: number
  dry_wet: 'dry' | 'wet' | 'undifferentiated' | 'Invalid Subzone'
  stocking: number
  /** Fields a comparison found missing on the way to the answer (see `lt`). */
  missing: Set<string>
}

/** Where the tree stopped: the Python line it returns from (`BCWFT_rowRef`), the fuel type and its modifier. */
export interface RuleResult {
  rowRef: number
  fuelType: string
  modifier: number | null
}

/** `FuelTyping.coniferList`. */
export const CONIFERS: readonly string[] = [
  'C', 'CW', 'Y', 'YC', 'F', 'FD', 'FDC', 'FDI', 'B', 'BA', 'BG', 'BL', 'H', 'HM', 'HW', 'HXM', 'J', 'JR',
  'P', 'PJ', 'PF', 'PL', 'PLI', 'PXJ', 'PY', 'PLC', 'PW', 'PA',
  'S', 'SB', 'SE', 'SS', 'SW', 'SX', 'SXB', 'SXE', 'SXL', 'SXS', 'SXW', 'SXX', 'T', 'TW',
] // prettier-ignore

/** `FuelTyping.dryBECzones`. */
export const DRY_BEC_ZONES: readonly string[] = ['BG', 'PP', 'IDF', 'MS']

/** `FuelTyping.becZones` and `becSubzones`: what the tool's form accepts. */
export const BEC_ZONES: readonly string[] = [
  'BAFA', 'BG', 'BWBS', 'CDF', 'CMA', 'CWH', 'ESSF', 'ICH', 'IDF', 'IMA', 'MH', 'MS', 'PP', 'SBPS', 'SBS', 'SWB',
] // prettier-ignore

/** Burn codes of `EARLIEST_NONLOGGING_DIST_TYPE` (`isBurned`). */
const BURN_CODES = ['B', 'BE', 'BG', 'BW', 'BR', 'NB']

/** Raised where the Python would raise (`None.startswith`): the tool records `FuelTyping-Error`. */
export class PythonRaised extends Error {}

export const rule = (rowRef: number, fuelType: string, modifier: number | null): RuleResult => ({
  rowRef,
  fuelType,
  modifier,
})

export const isNone = (value: unknown) => value === null || value === undefined
export const truthy = (value: unknown) => Boolean(value)
export const isIn = (value: string | number | null, list: readonly (string | number | null)[]) =>
  list.includes(value ?? null)
/** `str(x)`: Python spells a missing value `None`. */
export const pyStr = (value: string | null) => (value === null ? 'None' : value)

export function startsWith(value: string | null, prefix: string, field = 'value') {
  if (value === null) throw new PythonRaised(`${field} is missing where the tool reads its first letters`)
  return value.startsWith(prefix)
}

type NumericField = { [K in keyof TreeState]: TreeState[K] extends number | null ? K : never }[keyof TreeState]

/**
 * `x < n` and its kin. With a missing `x` Python raises on `None` and answers false on the NaN a geodatabase
 * read gives; the tool runs on geodatabase reads, so missing answers false here too, and the field is
 * recorded so a result says what it was decided without.
 */
function compare(s: TreeState, field: NumericField, test: (x: number) => boolean) {
  const x = s[field]
  if (x === null || Number.isNaN(x)) {
    s.missing.add(field)
    return false
  }
  return test(x)
}
export const lt = (s: TreeState, f: NumericField, n: number) => compare(s, f, (x) => x < n)
export const le = (s: TreeState, f: NumericField, n: number) => compare(s, f, (x) => x <= n)
export const gt = (s: TreeState, f: NumericField, n: number) => compare(s, f, (x) => x > n)
export const ge = (s: TreeState, f: NumericField, n: number) => compare(s, f, (x) => x >= n)

const species = (s: FuelTypingInput) =>
  ([1, 2, 3, 4, 5, 6] as const).map((n) => ({
    code: s[`SPECIES_CD_${n}`],
    pct: s[`SPECIES_PCT_${n}`],
  }))

/** Pandas' `max()` of the percentages: missing ones skipped, NaN when none is left. */
function maxPct(values: (number | null)[]) {
  const present = values.filter((v): v is number => v !== null && !Number.isNaN(v))
  return present.length ? Math.max(...present) : Number.NaN
}

/**
 * `checkDomConifers`: whether the conifers in `list` lead the stand's other conifers, by their largest
 * percentage, with a tie going to whichever is listed first.
 */
export function domConifers(s: FuelTypingInput, list: readonly string[]) {
  const all = species(s)
  const codes = all.map((x) => x.code)
  const mine = all.filter((x) => x.code !== null && list.includes(x.code))
  const other = all.filter((x) => x.code !== null && !list.includes(x.code) && CONIFERS.includes(x.code))
  const mineMax = mine.length ? maxPct(mine.map((x) => x.pct)) : 0
  const otherMax = other.length ? maxPct(other.map((x) => x.pct)) : 0
  if (mineMax !== 0 && mineMax === otherMax) return codes.indexOf(mine[0].code) < codes.indexOf(other[0].code)
  return mineMax > otherMax
}

/** `getFuelType`'s preparation: everything the tree reads besides the input. */
export function treeState(input: FuelTypingInput, season: Season, asOfYear: number): TreeState {
  const lag = (year: number | null) => (year === null ? null : year > asOfYear ? 0 : asOfYear - year)
  let pct = 0
  for (const { code, pct: p } of species(input)) if (code !== null && p !== null && CONIFERS.includes(code)) pct += p
  const first = input.BEC_SUBZONE?.[0]
  return {
    ...input,
    season,
    is_vegetated: input.BCLCS_LEVEL_1 === 'V' ? true : input.BCLCS_LEVEL_1 === 'N' ? false : null,
    is_forested: input.BCLCS_LEVEL_2 === 'T' ? true : input.BCLCS_LEVEL_2 === 'N' ? false : null,
    is_logged: input.HARVEST_YEAR !== null,
    is_burned: isIn(input.EARLIEST_NONLOGGING_DIST_TYPE, BURN_CODES),
    harv_lag: lag(input.HARVEST_YEAR),
    dist_lag: lag(input.EARLIEST_NONLOGGING_DIST_YEAR),
    pct_cnfr: Math.min(pct, 100),
    dry_wet:
      first === 'd' || first === 'x'
        ? 'dry'
        : first === 'm' || first === 'w' || first === 'v'
          ? 'wet'
          : first === 'u'
            ? 'undifferentiated'
            : 'Invalid Subzone',
    stocking: (input.VRI_LIVE_STEMS_PER_HA ?? 0) + (input.VRI_DEAD_STEMS_PER_HA ?? 0),
    missing: new Set(),
  }
}
