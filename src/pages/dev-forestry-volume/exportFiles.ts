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

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const fixed = (v: number | null, d: number) => (v === null ? '' : v.toFixed(d))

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
