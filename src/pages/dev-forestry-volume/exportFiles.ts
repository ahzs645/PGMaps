/**
 * What Save & export writes: every estimate with its definition, support and exclusions as CSV, the
 * inventory pieces inside the area with their m³/ha as GeoJSON, and a README naming the sources and
 * what the figures are not. DOM and network free; the page zips and saves.
 */
import {
  estimateCoverage,
  estimateDensity,
  QUANTITY_LABELS,
  type VolumeEstimate,
} from '@/lib/forestry/timberVolume/types'
import type { VriPieceResult } from '@/lib/forestry/timberVolume/vriArea'
import type { BestChoice } from '@/lib/forestry/timberVolume/methods'
import type { CompiledPlot, CompiledTree } from '@/lib/forestry/timberVolume/fieldSample'

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const fixed = (v: number | null, d: number) => (v === null ? '' : v.toFixed(d))

/** Keep the chosen estimate's definition and support attached to a note sent back to planning. */
export function volumePlanSummary(best: BestChoice | null): string | null {
  const total = best?.estimate.totalM3
  if (!best || total == null) return null
  const { estimate: e, reason } = best
  const excludedHa = e.excluded.reduce((sum, x) => sum + x.ha, 0)
  const quantity = QUANTITY_LABELS[e.quantity]
  const definition = e.definition.startsWith(quantity) ? e.definition : `${quantity} (${e.definition})`
  return [
    // Always grouped with commas, whatever the browser's language: `volumeInSummary` reads it back.
    `${Math.round(total).toLocaleString('en-CA')} m³ over ${e.supportedHa.toFixed(2)} ha · ${definition}.`,
    e.missingHa > 0.005 || excludedHa > 0.005
      ? `${e.missingHa.toFixed(2)} ha missing, ${excludedHa.toFixed(2)} ha excluded.`
      : '',
    e.dates.length ? `${e.dates.join(' · ')}.` : 'No adjustment to the planned year.',
    reason,
    ...e.partial,
  ]
    .filter(Boolean)
    .join(' ')
}

/** The total a plan summary states, read back from its own words so a kept result and a worked-out one agree. */
export function volumeInSummary(summary: string | undefined): number | undefined {
  const stated = /^([\d,]+) m³ over /.exec(summary ?? '')
  return stated ? Number(stated[1].replace(/,/g, '')) : undefined
}

export function estimatesCsv(areaName: string, estimates: readonly VolumeEstimate[]) {
  const header = [
    'area',
    'method_id',
    'label',
    'quantity',
    'definition',
    'evidence',
    'total_m3',
    'm3_per_ha',
    'supported_ha',
    'area_ha',
    'missing_ha',
    'coverage',
    'excluded',
    'partial',
    'dates',
    'source',
    'se_m3',
    'ci95_low_m3',
    'ci95_high_m3',
  ]
  const rows = estimates.map((e) => [
    areaName,
    e.methodId,
    e.label,
    QUANTITY_LABELS[e.quantity],
    e.definition,
    e.evidence,
    fixed(e.totalM3, 1),
    fixed(estimateDensity(e), 1),
    e.supportedHa.toFixed(3),
    e.areaHa.toFixed(3),
    e.missingHa.toFixed(3),
    estimateCoverage(e).toFixed(4),
    e.excluded.map((x) => `${x.label}: ${x.ha.toFixed(2)} ha${x.m3 ? `, ${x.m3.toFixed(0)} m3` : ''}`).join('; '),
    e.partial.join(' '),
    e.dates.join('; '),
    e.source,
    fixed(e.uncertainty?.seM3 ?? null, 1),
    fixed(e.uncertainty?.ci95[0] ?? null, 1),
    fixed(e.uncertainty?.ci95[1] ?? null, 1),
  ])
  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

export function piecesGeoJson(pieces: readonly VriPieceResult[]) {
  return JSON.stringify({
    type: 'FeatureCollection',
    features: pieces.map((p) => ({
      type: 'Feature',
      geometry: p.geometry,
      properties: {
        FEATURE_ID: p.featureId,
        area_ha: Number(p.areaHa.toFixed(4)),
        m3_per_ha: p.result.density,
        m3: p.result.density === null ? null : Number((p.result.density * p.areaHa).toFixed(2)),
        status: p.result.status,
        utilization_cm: p.result.utilization === null ? null : p.result.utilization / 10,
        species: p.attributes.speciesCode,
        age: p.attributes.ageYears,
        projected: p.attributes.projectedDate,
      },
    })),
  })
}

export function volumeReadme(areaName: string, estimates: readonly VolumeEstimate[], best: BestChoice | null) {
  return [
    `Timber volume for ${areaName}, saved from PGMaps`,
    '',
    best
      ? `Best available: ${best.estimate.label}, ${best.estimate.totalM3?.toFixed(0)} m3 over ${best.estimate.supportedHa.toFixed(2)} ha. ${best.reason}`
      : 'No source gave a volume for this area.',
    '',
    'Files',
    '  estimates.csv      every estimate with its quantity, definition, supported and missing area, and exclusions',
    '  vri-pieces.geojson the inventory polygons clipped to the area (WGS84), each with its m3/ha under the settings',
    '',
    'Reading the figures',
    '  A total is over its supported area only; missing ground is not zero. Different quantities (net inventory,',
    '  gross stem, a biomass scenario) are listed side by side and are not interchangeable. VRI volumes are net of',
    '  decay, waste and breakage and are inventory projections, not a cruise. Agreement between two estimates is a',
    '  consistency check, not a validation.',
    '',
    'Sources',
    ...[...new Set(estimates.map((e) => e.source))].map((s) => `  ${s}`),
    '',
  ].join('\r\n')
}

/** Every measured tree with its BC taper volumes and expansion, so each plot's figure can be checked. */
export function fieldTreesCsv(trees: readonly CompiledTree[]) {
  const header = [
    'plot',
    'species',
    'species_group',
    'dbh_cm',
    'height_m',
    'height_estimated',
    'live',
    'bec',
    'per_ha',
    'whole_stem_m3',
    'merch_m3',
    'merch_top_height_m',
    'merch_m3_per_ha',
    'problem',
  ]
  const rows = trees.map((t) => [
    t.plot,
    t.species,
    t.speciesGroup ?? '',
    t.dbhCm,
    t.heightM === null ? '' : Number(t.heightM.toFixed(2)),
    t.heightEstimated ? 'Y' : 'N',
    t.live ? 'Y' : 'N',
    t.bec ?? '',
    t.perHa.toFixed(4),
    fixed(t.volume?.wholeStemM3 ?? null, 5),
    fixed(t.volume?.merchantableM3 ?? null, 5),
    fixed(t.volume?.topHeightM ?? null, 1),
    t.merchM3ha.toFixed(3),
    t.problem ?? '',
  ])
  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

export function fieldPlotsCsv(plots: readonly CompiledPlot[]) {
  const header = [
    'plot',
    'lon',
    'lat',
    'trees',
    'trees_without_volume',
    'stems_per_ha',
    'basal_area_m2_ha',
    'merch_m3_ha',
    'whole_stem_m3_ha',
  ]
  const rows = plots.map((p) => [
    p.id,
    p.lonLat?.[0] ?? '',
    p.lonLat?.[1] ?? '',
    p.trees,
    p.missing,
    p.stemsHa.toFixed(1),
    p.basalAreaM2ha.toFixed(2),
    p.merchM3ha.toFixed(2),
    p.wholeStemM3ha.toFixed(2),
  ])
  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}
