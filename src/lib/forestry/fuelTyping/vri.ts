/**
 * VRI rank-1 polygons as the fuel typing's input: the attributes it reads, read for a view from DataBC's
 * WFS (`VEG_COMP_LYR_R1_POLY`, Open Government Licence – BC) and parsed. DOM free; `fetch` is passed in.
 */
import { clampVegetationBounds, MAX_VEGETATION_FEATURES } from '@/lib/forestry/bcVegetationWfs'
import { VRI_LAYER } from '@/lib/forestry/timberVolume/vriArea'
import { wfsRead, type Fetch } from '@/lib/forestry/wfsReads'
import type { FuelTypingInput } from './rules'

const SPECIES = [1, 2, 3, 4, 5, 6].flatMap((n) => [`SPECIES_CD_${n}`, `SPECIES_PCT_${n}`])

/** What `fuelTypeOf` reads, by its VRI names, plus the polygon's id and shape. */
export const FUEL_TYPING_VRI_FIELDS = [
  'GEOMETRY',
  'FEATURE_ID',
  'COAST_INTERIOR_CD',
  'BCLCS_LEVEL_1',
  'BCLCS_LEVEL_2',
  'BCLCS_LEVEL_3',
  'BCLCS_LEVEL_4',
  'BCLCS_LEVEL_5',
  'BEC_ZONE_CODE',
  'BEC_SUBZONE',
  'EARLIEST_NONLOGGING_DIST_TYPE',
  'EARLIEST_NONLOGGING_DIST_DATE',
  'HARVEST_DATE',
  'CROWN_CLOSURE',
  'PROJ_HEIGHT_1',
  'PROJ_AGE_1',
  'VRI_LIVE_STEMS_PER_HA',
  'VRI_DEAD_STEMS_PER_HA',
  'STAND_PERCENTAGE_DEAD',
  'INVENTORY_STANDARD_CD',
  'NON_PRODUCTIVE_CD',
  'LAND_COVER_CLASS_CD_1',
  ...SPECIES,
] as const

const text = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null)
const number = (v: unknown) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN
  return Number.isFinite(n) ? n : null
}
/** DataBC writes dates as `2010-10-31Z`; only the year counts. */
const year = (v: unknown) => {
  const m = typeof v === 'string' ? /^(\d{4})-\d{2}-\d{2}/.exec(v) : null
  return m ? Number(m[1]) : null
}

/**
 * One polygon's properties as the tree's input. `NON_PRODUCTIVE_CD` is text in the public layer and a number
 * in the tool (`11`, `35`, `42`…), so it is read as a number.
 */
export function vriFuelTypingInput(p: Record<string, unknown>): FuelTypingInput {
  const species = Object.fromEntries(
    [1, 2, 3, 4, 5, 6].flatMap((n) => [
      [`SPECIES_CD_${n}`, text(p[`SPECIES_CD_${n}`])?.toUpperCase() ?? null],
      [`SPECIES_PCT_${n}`, number(p[`SPECIES_PCT_${n}`])],
    ]),
  ) as Pick<FuelTypingInput, `SPECIES_CD_${1 | 2 | 3 | 4 | 5 | 6}` | `SPECIES_PCT_${1 | 2 | 3 | 4 | 5 | 6}`>
  return {
    COAST_INTERIOR_CD: text(p.COAST_INTERIOR_CD),
    BCLCS_LEVEL_1: text(p.BCLCS_LEVEL_1),
    BCLCS_LEVEL_2: text(p.BCLCS_LEVEL_2),
    BCLCS_LEVEL_3: text(p.BCLCS_LEVEL_3),
    BCLCS_LEVEL_4: text(p.BCLCS_LEVEL_4),
    BCLCS_LEVEL_5: text(p.BCLCS_LEVEL_5),
    BEC_ZONE_CODE: text(p.BEC_ZONE_CODE),
    BEC_SUBZONE: text(p.BEC_SUBZONE),
    EARLIEST_NONLOGGING_DIST_TYPE: text(p.EARLIEST_NONLOGGING_DIST_TYPE),
    EARLIEST_NONLOGGING_DIST_YEAR: year(p.EARLIEST_NONLOGGING_DIST_DATE),
    HARVEST_YEAR: year(p.HARVEST_DATE),
    CROWN_CLOSURE: number(p.CROWN_CLOSURE),
    PROJ_HEIGHT_1: number(p.PROJ_HEIGHT_1),
    PROJ_AGE_1: number(p.PROJ_AGE_1),
    VRI_LIVE_STEMS_PER_HA: number(p.VRI_LIVE_STEMS_PER_HA),
    VRI_DEAD_STEMS_PER_HA: number(p.VRI_DEAD_STEMS_PER_HA),
    STAND_PERCENTAGE_DEAD: number(p.STAND_PERCENTAGE_DEAD),
    INVENTORY_STANDARD_CD: text(p.INVENTORY_STANDARD_CD),
    NON_PRODUCTIVE_CD: number(p.NON_PRODUCTIVE_CD),
    LAND_COVER_CLASS_CD_1: text(p.LAND_COVER_CLASS_CD_1),
    ...species,
  }
}

/** Every VRI polygon touching the bounds, with the fuel typing's fields; `truncated` past the page's cap. */
export function readFuelTypingVri(
  bounds: [number, number, number, number],
  fetch: Fetch,
  { signal }: { signal?: AbortSignal } = {},
) {
  const [w, s, e, n] = clampVegetationBounds(bounds)
  return wfsRead({
    fetch,
    signal,
    layer: VRI_LAYER,
    filter: `BBOX(GEOMETRY,${w},${s},${e},${n},'EPSG:4326')`,
    propertyName: FUEL_TYPING_VRI_FIELDS.join(','),
    sortBy: 'FEATURE_ID',
    cap: MAX_VEGETATION_FEATURES,
  })
}
