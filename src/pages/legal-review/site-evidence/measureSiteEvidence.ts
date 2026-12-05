import RelateOp from 'jsts/org/locationtech/jts/operation/relate/RelateOp.js'
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js'
import { SITE_EVIDENCE_FORMAT, type GisSiteEvidence } from '@ahzs645/legalkit/site-evidence'
import { area, intersection, reader, robust, SQ_M_PER_HA, toAlbers, type Shape } from '@/lib/geo/albersOverlay'
import mappedBoundary from './prince-george-csd-2026.json'
import {
  CENSUS_LAYER,
  MAPPED_AREA,
  PILOT_BOUNDARY,
  PILOT_SCENARIO,
  PILOT_SITE_ID,
  validSiteId,
} from './siteEvidenceConfig'

const METHOD = 'PGMaps JSTS polygon intersection in BC Albers (EPSG:3005), snapped to 1 cm with a 10 cm overlay retry.'

/** Exact revision of the stored WGS84 polygon coordinates and geometry type. */
async function boundaryVersion(footprint: Shape) {
  const bytes = new TextEncoder().encode(JSON.stringify([footprint.type, footprint.coordinates]))
  const sha256 = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return `sha256:${Array.from(sha256, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
}

/** Area-only overlay and a separate geometric predicate so boundary contact can be true at zero hectares. */
export function measureMappedOverlap(footprint: Shape, mappedArea: Shape) {
  if (!IsValidOp.isValid(reader.read(footprint)) || !IsValidOp.isValid(reader.read(mappedArea))) {
    throw new Error('The case and mapped area must be valid polygons to measure overlap.')
  }
  const site = toAlbers(footprint)
  const target = toAlbers(mappedArea)
  if (!(area(site) > 0 && area(target) > 0)) throw new Error('A valid site and mapped area polygon are required.')
  const intersectionHectares = area(intersection(site, target)) / SQ_M_PER_HA
  if (!Number.isFinite(intersectionHectares)) throw new Error('The overlap could not be measured.')
  return {
    intersects: intersectionHectares > 0 || robust((a, b) => RelateOp.intersects(a, b), site, target),
    intersectionHectares,
  }
}

/** The portable record carries the finding and its provenance. The case and shape stay in PGMaps. */
export async function measureSiteEvidence({
  footprint,
  siteId,
  workflowUrl,
  scenario,
  recordedAt,
}: {
  footprint: Shape
  siteId: string
  workflowUrl: string
  scenario?: string
  recordedAt: string
}): Promise<GisSiteEvidence> {
  if (!validSiteId(siteId)) throw new Error('Enter a site ID using letters, numbers, or : _ . -')
  const site = { siteId: siteId.trim(), boundaryVersion: await boundaryVersion(footprint) }
  const sourceUrl = new URL(workflowUrl)
  if (scenario === PILOT_SCENARIO && site.siteId === PILOT_SITE_ID && site.boundaryVersion === PILOT_BOUNDARY) {
    sourceUrl.searchParams.set('scenario', PILOT_SCENARIO)
  }
  return {
    format: SITE_EVIDENCE_FORMAT,
    kind: 'gis',
    site,
    source: {
      recordId: `pgmaps:site-evidence:${site.siteId}`,
      recordVersion: `bc-albers-jsts-v1:${recordedAt}`,
      recordedAt,
      access: 'public',
      url: sourceUrl.href,
    },
    status: 'measured',
    layer: CENSUS_LAYER,
    area: MAPPED_AREA,
    method: METHOD,
    ...measureMappedOverlap(footprint, mappedBoundary.geometry as Shape),
    unit: 'ha',
  }
}
