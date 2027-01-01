/**
 * Climate-based seed transfer (CBST) seed source and seedlot selection, ported to TypeScript from
 * the BC Government's CBST Seedlot Selection Tool (bcgov/nr-seedtransfer-map, Apache-2.0, commit
 * a1c629bf, `docs/scripts/main.js`, `speciesStore.js`, `becStore.js`). See `NOTICE-CBST.md`.
 *
 * The tool does no climate arithmetic in the browser: the Ministry's tables already hold, for each
 * species, every plantation (site) BEC variant and every seed BEC variant, the predicted height of
 * seed from the seed variant grown at the site as a share of the best local source (`HTp_pred`), and
 * the registered seedlots by seed variant. A seed variant is an acceptable source for a site when its
 * `HTp_pred` reaches the species' minimum (97.5% for most); a block in several variants takes only the
 * seed variants acceptable in all of them. DOM-free.
 */

/** Minimum predicted relative height (%) by species, as `speciesStore.js` lists them. */
export const CBST_SPECIES = [
  { code: 'AT', name: 'Trembling aspen', minPercent: 97.5 },
  { code: 'BA', name: 'Amabilis fir', minPercent: 97.5 },
  { code: 'BG', name: 'Grand fir', minPercent: 98.5 },
  { code: 'BL', name: 'Subalpine fir', minPercent: 97.0 },
  { code: 'CW', name: 'Western redcedar', minPercent: 98.0 },
  { code: 'DR', name: 'Red alder', minPercent: 97.5 },
  { code: 'EP', name: 'Paper birch', minPercent: 97.5 },
  { code: 'FDC', name: 'Coastal Douglas-fir', minPercent: 97.5 },
  { code: 'FDI', name: 'Interior Douglas-fir', minPercent: 97.5 },
  { code: 'HM', name: 'Mountain hemlock', minPercent: 97.5 },
  { code: 'HW', name: 'Western hemlock', minPercent: 97.5 },
  { code: 'LT', name: 'Tamarack', minPercent: 97.5 },
  { code: 'LW', name: 'Western larch', minPercent: 97.5 },
  { code: 'PA', name: 'Whitebark pine', minPercent: 96.5 },
  { code: 'PJ', name: 'Jack pine', minPercent: 97.5 },
  { code: 'PLC', name: 'Shore pine', minPercent: 97.5 },
  { code: 'PLI', name: 'Interior lodgepole pine', minPercent: 97.5 },
  { code: 'PW', name: 'Western white pine', minPercent: 96.0 },
  { code: 'PY', name: 'Ponderosa pine', minPercent: 96.0 },
  { code: 'SB', name: 'Black spruce', minPercent: 97.5 },
  { code: 'SS', name: 'Sitka spruce', minPercent: 97.0 },
  { code: 'SX', name: 'Interior spruce', minPercent: 97.5 },
  { code: 'SXS', name: 'Sitka x interior spruce', minPercent: 97.5 },
  { code: 'YC', name: 'Yellow-cedar', minPercent: 96.0 },
] as const

export type CbstSpecies = (typeof CBST_SPECIES)[number]['code']

export const isCbstSpecies = (code: string): code is CbstSpecies => CBST_SPECIES.some((s) => s.code === code)

/** The species' minimum `HTp_pred`, as a share (0.975). */
export function minimumShare(species: CbstSpecies): number {
  return CBST_SPECIES.find((s) => s.code === species)!.minPercent / 100
}

/**
 * The BEC 10 variants in the order of `becStore.js`. The published tables are point files whose x is
 * 10 × a variant's place in this list, so a variant's rows are read by that box; the order must stay
 * exactly the tool's.
 */
// prettier-ignore
export const CBST_VARIANTS = [
  'BAFAun','BAFAunp','BGxh1','BGxh2','BGxh3','BGxw1','BGxw2','BWBSdk','BWBSmk','BWBSmw','BWBSvk','BWBSwk1','BWBSwk2',
  'BWBSwk3','CDFmm','CMAun','CMAunp','CMAwh','CWHdm','CWHds1','CWHds2','CWHmm1','CWHmm2','CWHms1','CWHms2','CWHun',
  'CWHvh1','CWHvh2','CWHvh3','CWHvm1','CWHvm2','CWHwh1','CWHwh2','CWHwm','CWHws1','CWHws2','CWHxm1','CWHxm2','ESSFdc1',
  'ESSFdc2','ESSFdc3','ESSFdcp','ESSFdcw','ESSFdk1','ESSFdk2','ESSFdkp','ESSFdkw','ESSFdv1','ESSFdv2','ESSFdvp','ESSFdvw',
  'ESSFmc','ESSFmcp','ESSFmh','ESSFmk','ESSFmkp','ESSFmm1','ESSFmm2','ESSFmm3','ESSFmmp','ESSFmmw','ESSFmv1','ESSFmv2',
  'ESSFmv3','ESSFmv4','ESSFmvp','ESSFmw','ESSFmw1','ESSFmw2','ESSFmwp','ESSFmww','ESSFun','ESSFunp','ESSFvc','ESSFvcp',
  'ESSFvcw','ESSFwc2','ESSFwc2w','ESSFwc3','ESSFwc4','ESSFwcp','ESSFwcw','ESSFwh1','ESSFwh2','ESSFwh3','ESSFwk1','ESSFwk2',
  'ESSFwm','ESSFwm1','ESSFwm2','ESSFwm3','ESSFwm4','ESSFwmp','ESSFwmw','ESSFwv','ESSFwvp','ESSFxc1','ESSFxc2','ESSFxc3',
  'ESSFxcp','ESSFxcw','ESSFxv1','ESSFxv2','ESSFxvp','ESSFxvw','ICHdk','ICHdm','ICHdw1','ICHdw3','ICHdw4','ICHmc1',
  'ICHmc1a','ICHmc2','ICHmk1','ICHmk2','ICHmk3','ICHmk4','ICHmk5','ICHmm','ICHmw1','ICHmw2','ICHmw3','ICHmw4','ICHmw5',
  'ICHvc','ICHvk1','ICHvk2','ICHwc','ICHwk1','ICHwk2','ICHwk3','ICHwk4','ICHxw','ICHxwa','IDFdc','IDFdk1','IDFdk2',
  'IDFdk3','IDFdk4','IDFdk5','IDFdm1','IDFdm2','IDFdw','IDFmw1','IDFmw2','IDFww','IDFww1','IDFxc','IDFxh1','IDFxh2',
  'IDFxh4','IDFxk','IDFxm','IDFxw','IDFxx2','IMAun','IMAunp','MHmm1','MHmm2','MHmmp','MHun','MHunp','MHwh','MHwh1',
  'MHwhp','MSdc1','MSdc2','MSdc3','MSdk','MSdk1','MSdk2','MSdm1','MSdm2','MSdm3','MSdm3w','MSdv','MSdw','MSmw1','MSmw2',
  'MSun','MSxk1','MSxk2','MSxk3','MSxv','PPdh2','PPxh1','PPxh2','PPxh3','SBPSdc','SBPSmc','SBPSmk','SBPSxc','SBSdh1',
  'SBSdh2','SBSdk','SBSdw1','SBSdw2','SBSdw3','SBSmc1','SBSmc2','SBSmc3','SBSmh','SBSmk1','SBSmk2','SBSmm','SBSmw',
  'SBSun','SBSvk','SBSwk1','SBSwk2','SBSwk3','SBSwk3a','SWBmk','SWBmks','SWBun','SWBuns','SWBvk','SWBvks',
] as const

/** The x-range of a variant's rows in the published point files, or null for a variant the tool lacks. */
export function variantBox(variant: string) {
  const index = (CBST_VARIANTS as readonly string[]).indexOf(variant)
  return index < 0 ? null : { minX: index * 10 - 1, minY: -1, maxX: index * 10 + 1, maxY: 1 }
}

/** One row of `<Species>_migrated_height_list_5`: a seed variant's predicted height at a site variant. */
export interface TransferRow {
  site: string
  seed: string
  /** Predicted height of the seed variant's seed at the site, as a share of the best local source. */
  htp: number
  /** The species is suitable in the site variant (`Sp_suit_site` = 1): the tool's map colour. */
  suitableAtSite: boolean
  /** The species is suitable in the seed variant (`Sp_suit_seed` = 1): the table's Suitability. */
  suitableAtSeed: boolean
  limit: string
}

/** One row of `<Species>_Seedlots`: a registered seedlot (or a seed variant with none) for a site. */
export interface SeedlotRow {
  site: string
  seed: string
  /** `MigrationDistance` in the file: the seed variant's `HTp_pred` at the site. */
  htp: number
  /** Empty when the row stands for a seed variant with no registered seedlot. */
  seedlot: string
  orchard: string
  /** Genetic worth as the file records it, trait and value (`GVO+14`: volume growth +14); '' for none. */
  gw: string
  /** The genetic worth's value, for ordering; null when none is recorded (`0` or blank). */
  gwValue: number | null
  geneticClass: string
}

type Raw = Record<string, unknown>
const text = (value: unknown) => (value === null || value === undefined ? '' : String(value).trim())
const share = (value: unknown) => {
  const n = typeof value === 'number' ? value : Number.parseFloat(text(value))
  return Number.isFinite(n) ? n : Number.NaN
}

export function transferRow(raw: Raw): TransferRow {
  return {
    site: text(raw.BECvar_site || raw.BECvarfut_plantation),
    seed: text(raw.BECvar_seed),
    htp: share(raw.HTp_pred),
    suitableAtSite: text(raw.Sp_suit_site) === '1',
    suitableAtSeed: text(raw.Sp_suit_seed) === '1',
    limit: text(raw.Limit),
  }
}

/** `GVO+14` -> 14; a bare number as it is; `0`, blank or unreadable -> null (none recorded). */
export function geneticWorthValue(code: string): number | null {
  const match = /([+-]?\d+(?:\.\d+)?)$/.exec(code)
  const value = match ? Number.parseFloat(match[1]!) : Number.NaN
  return Number.isFinite(value) && value !== 0 ? value : null
}

export function seedlotRow(raw: Raw): SeedlotRow {
  const gwValue = geneticWorthValue(text(raw.GW))
  return {
    site: text(raw.BECvar_site || raw.BECvarfut_plantation),
    seed: text(raw.BECvar_seed),
    htp: share(raw.MigrationDistance),
    seedlot: text(raw.Seedlot),
    orchard: text(raw.Orchard),
    gw: gwValue === null ? '' : text(raw.GW),
    gwValue,
    geneticClass: text(raw.GeneticClass),
  }
}

/**
 * Keeps the rows of the first list whose seed variant appears in every other list, as `main.js`'s
 * `getIntersection` does (it keeps the first variant's row, and so its `HTp_pred`).
 */
export function intersectBySeed<T extends { seed: string }>(lists: readonly (readonly T[])[]): T[] {
  if (lists.length === 0) return []
  const others = lists.slice(1).map((list) => new Set(list.map((row) => row.seed)))
  return lists[0].filter((row) => others.every((seeds) => seeds.has(row.seed)))
}

/**
 * Acceptable seed sources for a block in `sites` (one to three BEC variants): each site's rows at or
 * over the species' minimum, joined by seed variant. `rowsBySite` holds each site variant's rows.
 */
export function acceptableSources(
  species: CbstSpecies,
  sites: readonly string[],
  rowsBySite: ReadonlyMap<string, readonly TransferRow[]>,
): TransferRow[] {
  const min = minimumShare(species)
  return intersectBySeed(
    sites.map((site) => (rowsBySite.get(site) ?? []).filter((row) => row.site === site && row.htp >= min)),
  )
}

/** Seedlots (and seed variants without one) that may be planted in `sites`, as the tool lists them. */
export function candidateSeedlots(
  species: CbstSpecies,
  sites: readonly string[],
  rowsBySite: ReadonlyMap<string, readonly SeedlotRow[]>,
): SeedlotRow[] {
  const min = minimumShare(species)
  return intersectBySeed(
    sites.map((site) => (rowsBySite.get(site) ?? []).filter((row) => row.site === site && row.htp >= min)),
  )
}

const CLASS_ORDER: Record<string, number> = { A: 0, B: 1 }

/**
 * Registered seedlots first by genetic class (A, then B, then unclassed), then genetic worth, then
 * predicted height, then number: a reading order, not the Ministry's ranking. Rows without a seedlot
 * number are left out (see `unregisteredSources`).
 */
export function rankSeedlots(rows: readonly SeedlotRow[]): SeedlotRow[] {
  return rows
    .filter((row) => row.seedlot !== '' && row.seedlot !== '0')
    .sort(
      (a, b) =>
        (CLASS_ORDER[a.geneticClass] ?? 2) - (CLASS_ORDER[b.geneticClass] ?? 2) ||
        (b.gwValue ?? -1) - (a.gwValue ?? -1) ||
        b.htp - a.htp ||
        a.seedlot.localeCompare(b.seedlot, undefined, { numeric: true }),
    )
}

/** Seed variants acceptable for the site for which the table lists no registered seedlot. */
export function unregisteredSources(rows: readonly SeedlotRow[]): string[] {
  const registered = new Set(rows.filter((row) => row.seedlot !== '' && row.seedlot !== '0').map((row) => row.seed))
  return [...new Set(rows.filter((row) => !registered.has(row.seed)).map((row) => row.seed))].sort()
}

/** Variants whose zone is coastal, where Pl and Fd mean the coastal varieties. */
const COASTAL_ZONES = ['CDF', 'CWH', 'MH', 'CMA']

/**
 * The CBST species for a CCISS species code at a BEC variant: Pl and Fd are split by variety (coastal
 * zones take PLC and FDC), Sx stays interior spruce, Se is read as interior spruce. Null when CBST has
 * no table for the species (Ac, Mb).
 */
export function cbstSpeciesFor(ccissSpecies: string, variant: string | null): CbstSpecies | null {
  const coastal = variant !== null && COASTAL_ZONES.some((zone) => variant.startsWith(zone))
  const code = ccissSpecies.trim().toUpperCase()
  if (code === 'PL') return coastal ? 'PLC' : 'PLI'
  if (code === 'FD') return coastal ? 'FDC' : 'FDI'
  if (code === 'SE') return 'SX'
  return isCbstSpecies(code) ? code : null
}
