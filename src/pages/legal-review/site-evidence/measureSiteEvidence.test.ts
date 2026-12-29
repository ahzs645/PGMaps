import { describe, expect, it } from 'vitest'
import { decodeSiteEvidence, encodeSiteEvidence } from '@ahzs645/legalkit/site-evidence'
import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { Shape } from '@/lib/geo/albersOverlay'
import { scenarioById } from '@/lib/legal/scenarios/scenarios'
import { caseFootprint } from '../reviewFile'
import { measureMappedOverlap, measureSiteEvidence } from './measureSiteEvidence'
import mappedBoundary from './prince-george-csd-2026.json'
import { CENSUS_LAYER, MAPPED_AREA, PILOT_BOUNDARY, PILOT_SCENARIO, PILOT_SITE_ID } from './siteEvidenceConfig'

const origin = lngLatToAlbers(-122.7, 53.9).map(Math.round)
const rectangle = (left: number, bottom: number, right: number, top: number): Shape => ({
  type: 'Polygon',
  coordinates: [
    [
      [left, bottom],
      [right, bottom],
      [right, top],
      [left, top],
      [left, bottom],
    ].map(([x, y]) => albersToLngLat(origin[0] + x, origin[1] + y)),
  ],
})

describe('PGMaps site evidence', () => {
  it('keeps positive, boundary-only, and disjoint intersections distinct', () => {
    const site = rectangle(0, 0, 100, 100)
    expect(measureMappedOverlap(site, rectangle(50, 0, 150, 100))).toEqual({
      intersects: true,
      intersectionHectares: 0.5,
    })
    expect(measureMappedOverlap(site, rectangle(100, 0, 150, 100))).toEqual({
      intersects: true,
      intersectionHectares: 0,
    })
    expect(measureMappedOverlap(site, rectangle(101, 0, 150, 100))).toEqual({
      intersects: false,
      intersectionHectares: 0,
    })
  })

  it('computes the worked case against the pinned StatCan CSD and exports only evidence', async () => {
    expect(mappedBoundary.properties).toMatchObject({ CSDUID: MAPPED_AREA.id, CSDNAME: MAPPED_AREA.name })
    const scenario = scenarioById(PILOT_SCENARIO)!
    const footprint = caseFootprint({ shape: scenario.shape })!
    const recordedAt = '2026-12-05T20:52:44.000Z'
    const workflowUrl = 'https://map.example/dev/forestry/legal-review'
    const evidence = await measureSiteEvidence({
      footprint,
      siteId: PILOT_SITE_ID,
      scenario: scenario.id,
      workflowUrl,
      recordedAt,
    })
    expect(evidence).toMatchObject({
      kind: 'gis',
      site: { siteId: PILOT_SITE_ID, boundaryVersion: PILOT_BOUNDARY },
      source: { recordedAt, url: `${workflowUrl}?scenario=${PILOT_SCENARIO}` },
      layer: CENSUS_LAYER,
      area: MAPPED_AREA,
      intersects: true,
      unit: 'ha',
    })
    expect(evidence.intersectionHectares).toBeCloseTo(268.859916, 5)
    expect(encodeSiteEvidence(evidence)).not.toMatch(/coordinates|"geometry"|"footprint"/)
    expect(decodeSiteEvidence(encodeSiteEvidence(evidence))).toEqual(evidence)
    const changed = await measureSiteEvidence({
      footprint: rectangle(0, 0, 100, 100),
      siteId: PILOT_SITE_ID,
      scenario: scenario.id,
      workflowUrl,
      recordedAt,
    })
    expect(changed.site.boundaryVersion).not.toBe(PILOT_BOUNDARY)
    expect(changed.source.url).toBe(workflowUrl)
  })
})
