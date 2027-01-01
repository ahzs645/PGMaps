/**
 * The timber volume pathways the research package names (`timber-volume-methods.json`, 1 December
 * 2026), what each needs, and whether it can run for an area here: a published inventory read live,
 * a file the person brings, a model run outside the page, or a calibration that does not exist yet.
 * `bestAvailable` picks the figure to lead with, and says why. DOM and network free.
 */
import { estimateCoverage, QUANTITY_LABELS, type VolumeEstimate, type VolumeQuantity } from './types'

export type MethodStatus =
  | 'ready'
  | 'partial'
  | 'available'
  | 'no-values'
  | 'needs-file'
  | 'needs-calibration'
  | 'outside'
  | 'unavailable'

export const STATUS_LABELS: Record<MethodStatus, string> = {
  ready: 'Ready',
  partial: 'Partial',
  available: 'Reads for an area',
  'no-values': 'No values here',
  'needs-file': 'Needs a file',
  'needs-calibration': 'Needs a calibrated model',
  outside: 'Runs outside this page',
  unavailable: 'Not available here',
}

export interface VolumeMethod {
  id: string
  name: string
  /** What it gives: a volume, structure to model volume from, a growth curve, or a scenario. */
  role: 'volume' | 'structure' | 'growth' | 'scenario'
  /** How it reaches this page. */
  access: 'live' | 'file' | 'outside' | 'model'
  /** What it needs before it gives a volume, in words. */
  needs: string
  page: string
}

export const VOLUME_METHODS: readonly VolumeMethod[] = [
  {
    id: 'bc_vri_volume_lookup',
    name: 'BC VRI published volume',
    role: 'volume',
    access: 'live',
    needs: 'Nothing: read live from DataBC for the area.',
    page: 'https://catalogue.data.gov.bc.ca/dataset/2ebb35d8-c82f-4a17-9c96-612ac3532d55',
  },
  {
    id: 'bc_evri_lefi_volume_import',
    name: 'Enhanced inventory / LEFI or licensee volume layer',
    role: 'volume',
    access: 'file',
    needs: 'Its volume layer: polygons with an m³/ha field, or an m³/ha GeoTIFF, with its definition.',
    page: 'https://www2.gov.bc.ca/gov/content/industry/forestry/managing-our-forest-resources/forest-inventory/forest-cover-inventories/light-detection-and-ranging',
  },
  {
    id: 'nrcan_ntems_gsv_2022',
    name: 'NRCan NTEMS gross stem volume 2022',
    role: 'volume',
    access: 'file',
    needs: 'A clip of the 30 m GeoTIFF: NFIS sends no CORS headers, so a web page cannot read it.',
    page: 'https://opendata.nfis.org/mapserver/nfis-change_eng.html',
  },
  {
    id: 'esa_cci_biomass_volume_scenario',
    name: 'ESA CCI biomass to stem volume (scenario)',
    role: 'scenario',
    access: 'live',
    needs: 'Nothing to read (CEDA, CORS); a stem fraction and wood density you set.',
    page: 'https://catalogue.ceda.ac.uk/uuid/6429d1aafe1e43b9b414e4a5a7f8b903',
  },
  {
    id: 'field_plot_sample',
    name: 'Field plots: measured trees with BC taper (FAIBBase), or plot volumes',
    role: 'volume',
    access: 'file',
    needs:
      'A CSV of trees (plot, species, DBH, height) or of plot m³/ha; a random sample of the area for a total with its error.',
    page: 'https://github.com/bcgov/FAIBBase',
  },
  {
    id: 'field_map_corrected',
    name: 'A map corrected by field plots (model-assisted total)',
    role: 'volume',
    access: 'file',
    needs: 'Field plots with coordinates, and a map (VRI or a raster) of the same quantity over the area.',
    page: 'https://research.fs.usda.gov/treesearch/60328',
  },
  {
    id: 'bc_vdyp_natural_stands',
    name: 'VDYP natural-stand yield',
    role: 'growth',
    access: 'outside',
    needs: 'A VDYP run (bcgov/nr-vdyp) on the stands; its yield tables can then be compared.',
    page: 'https://github.com/bcgov/nr-vdyp',
  },
  {
    id: 'bc_tipsy_managed_stands',
    name: 'TIPSY managed-stand yield tables',
    role: 'growth',
    access: 'outside',
    needs: 'TIPSY 4.8 / BatchTIPSY output tables for the managed-stand scenario.',
    page: 'https://www2.gov.bc.ca/gov/content/industry/forestry/managing-our-forest-resources/forest-inventory/growth-and-yield-modelling/tree-and-stand-simulator-tass',
  },
  {
    id: 'als_area_based_local_plots',
    name: 'Airborne LiDAR area-based model with local plots',
    role: 'volume',
    access: 'model',
    needs: 'LiDAR metrics and measured plot volumes in the same definition (see LiDAR forest volume).',
    page: 'https://publications.gc.ca/site/eng/9.843782/publication.html',
  },
  {
    id: 'chm_only_local_volume_calibration',
    name: 'Canopy height model with a local calibration',
    role: 'structure',
    access: 'model',
    needs: 'A CHM and plots to fit a CHM-surface volume model; surface percentiles are not return percentiles.',
    page: 'https://source.coop/tge-labs/meta-chm-v2',
  },
  {
    id: 'individual_tree_crown_inferred_dbh',
    name: 'Individual crowns with inferred DBH',
    role: 'structure',
    access: 'model',
    needs: 'Detected crowns, a DBH model and a completeness check: crowns are missed and merged.',
    page: 'https://github.com/ahzs645/PGMaps/blob/main/docs/research/lidar-tree-inventory.md',
  },
  {
    id: 'scanfi_v2_covariates',
    name: 'SCANFI v2 structure (NRCan)',
    role: 'structure',
    access: 'file',
    needs: 'A clip (no CORS); height, closure, biomass and species, but no volume.',
    page: 'https://open.canada.ca/data/en/dataset/18e6a919-53fd-41ce-b4e2-44a9707c52dc',
  },
  {
    id: 'meta_wri_chmv2_height',
    name: 'Meta CHM v2 canopy height',
    role: 'structure',
    access: 'model',
    needs: 'Height is readable here (road design, Canopy height); a volume needs a calibrated model.',
    page: 'https://source.coop/tge-labs/meta-chm-v2',
  },
  {
    id: 'eth_canopy_height_2020',
    name: 'ETH global canopy height 2020',
    role: 'structure',
    access: 'model',
    needs: 'Height is readable here; a volume needs a calibrated model.',
    page: 'https://langnico.github.io/globalcanopyheight',
  },
  {
    id: 'nasa_high_latitude_height_2020',
    name: 'NASA high-latitude ICESat-2/HLS height 2020',
    role: 'structure',
    access: 'model',
    needs: 'Height only; a volume needs a calibrated model.',
    page: 'https://daac.ornl.gov/ABOVE/guides/High_Latitude_VegHt_ICESat2.html',
  },
  {
    id: 'icesat2_atl08_height_reference',
    name: 'ICESat-2 ATL08 height samples',
    role: 'structure',
    access: 'model',
    needs: 'Sparse tracks for checking heights, not a surface.',
    page: 'https://slideruleearth.io/',
  },
  {
    id: 'alphaearth_local_volume_regression',
    name: 'AlphaEarth embeddings with a local regression',
    role: 'structure',
    access: 'model',
    needs: 'A regression fitted to independent volume references, tested on held-out ground.',
    page: 'https://source.coop/tge-labs/aef',
  },
  {
    id: 'globbiomass_2010_gsv',
    name: 'GlobBiomass 2010 growing-stock volume',
    role: 'volume',
    access: 'file',
    needs: 'A clip of the 2010 GSV raster; older and coarser than NTEMS 2022.',
    page: 'https://doi.pangaea.de/10.1594/PANGAEA.894711',
  },
]

/**
 * Among estimates of the requested quantity: lead with a local layer whose definition is named, then
 * the inventory, then a national map. A scenario never leads (`docs/forestry-timber-volume.md`,
 * **Best available**).
 */
const EVIDENCE_RANK: Record<VolumeEstimate['evidence'], number> = {
  field: 0,
  imported: 1,
  inventory: 2,
  national: 3,
  scenario: 4,
}
/** An estimate leads only if it covers this share of the area; else a fuller one leads, with a note. */
export const BEST_MIN_COVERAGE = 0.5

export interface BestChoice {
  estimate: VolumeEstimate
  reason: string
}

/** Why each estimate with a value cannot be the best figure for `target`; empty for those that can. */
export function setAsideReason(e: VolumeEstimate, target: VolumeQuantity): string | null {
  if (e.totalM3 === null) return null
  if (e.evidence === 'scenario') return `${e.label} is a scenario, a sensitivity range, never the best figure`
  if (e.quantity === 'unknown') return `${e.label} has no volume definition yet: name its quantity in step 2 to rank it`
  if (e.quantity !== target)
    return `${e.label} measures ${QUANTITY_LABELS[e.quantity].toLowerCase()}, not ${QUANTITY_LABELS[target].toLowerCase()}`
  return null
}

export function bestAvailable(
  estimates: readonly VolumeEstimate[],
  { target = 'net-inventory' }: { target?: VolumeQuantity } = {},
): BestChoice | null {
  const usable = estimates.filter((e) => e.totalM3 !== null && setAsideReason(e, target) === null)
  if (!usable.length) return null
  const covered = usable.filter((e) => estimateCoverage(e) >= BEST_MIN_COVERAGE)
  const pool = covered.length ? covered : usable
  const [best] = [...pool].sort(
    (a, b) =>
      EVIDENCE_RANK[a.evidence] - EVIDENCE_RANK[b.evidence] ||
      // Two field estimates: the more precise one (a map corrected by the plots, usually).
      (a.uncertainty && b.uncertainty ? a.uncertainty.seM3 - b.uncertainty.seM3 : 0) ||
      estimateCoverage(b) - estimateCoverage(a),
  )
  const why = {
    field:
      'field plots measured in this area are the most direct evidence, if they were laid out as a probability sample',
    imported: 'your volume layer for this ground, with its definition named, is preferred over province-wide sources',
    inventory: 'the published BC inventory is the best source here without a local volume layer',
    national: 'no local layer or BC inventory value covers enough of the area; NTEMS is a strategic national map',
    scenario: '',
  }[best.evidence]
  const thin = !covered.length ? ` No source covers ${BEST_MIN_COVERAGE * 100}% of the area.` : ''
  return { estimate: best, reason: `${best.label}: ${why}.${thin}` }
}

/** Each pathway's state for the area, from what was read and brought. */
export function methodStates(estimates: readonly VolumeEstimate[], { vriFailed = false } = {}) {
  return VOLUME_METHODS.map((method) => {
    const found = estimates.filter((e) => e.methodId === method.id)
    let status: MethodStatus
    if (found.some((e) => e.totalM3 !== null))
      status = found.some((e) => estimateCoverage(e) >= 0.99 && !e.partial.some((p) => /stopped/.test(p)))
        ? 'ready'
        : 'partial'
    else if (method.id === 'bc_vri_volume_lookup' && vriFailed) status = 'unavailable'
    else if (found.length) status = 'no-values'
    else if (method.access === 'file') status = 'needs-file'
    else if (method.access === 'outside') status = 'outside'
    else if (method.access === 'model') status = 'needs-calibration'
    else status = 'available'
    return { method, status, estimates: found }
  })
}
