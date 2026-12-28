import { describe, expect, it } from 'vitest'
import type { Shape } from '@/lib/geo/albersOverlay'
import { compareParcelLayers, type ComparisonLayer } from './parcelComparison'
import { parcelComparisonLink, readComparisonSelection } from './ParcelComparisonPanel'
import { writeHtml } from 'document-kit/html'
import { parcelReportDocument, parcelReportHtml } from './parcelReport'
import { parcelReviewItems } from './parcelReviewEvidence'

function rect(from: number, to: number): Shape {
  return {
    type: 'Polygon',
    coordinates: [
      [
        [-122.75 + from, 53.91],
        [-122.75 + to, 53.91],
        [-122.75 + to, 53.911],
        [-122.75 + from, 53.911],
        [-122.75 + from, 53.91],
      ],
    ],
  }
}
const whole = rect(0, 0.002)
const layer = (pids: string[], shapes: Shape[], kind: ComparisonLayer['kind'] = 'observation'): ComparisonLayer => ({
  label: kind,
  date: '2026-12-09',
  kind,
  sources: [{ label: 'City', url: 'https://example.com' }],
  parcels: shapes.map((geometry, i) => ({
    type: 'Feature',
    geometry,
    properties: kind === 'exhibit' ? { Label: 'Adopted footprint' } : { ParcelID: pids[i] },
  })),
  zoning: shapes.map((geometry) => ({ type: 'Feature', geometry, properties: { ZONECODE: 'RT2' } })),
})
const parent = layer(['005287391'], [whole])
const daughters = layer(
  ['032592493', '032592507', '111222333'],
  [rect(0, 0.001), rect(0.001, 0.002), rect(0.002, 0.003)],
)

describe('dated parcel comparisons', () => {
  it('links both daughters from a selected daughter and rejects an edge-only neighbour', () => {
    const result = compareParcelLayers(parent, daughters, rect(0, 0.001), '032592493')
    expect(result.hasSplit).toBe(true)
    expect(result.hasConsolidation).toBe(false)
    expect(result.overlaps.map((x) => x.later).sort()).toEqual(['032592493', '032592507'])
    for (const link of result.overlaps) {
      expect(link.earlierShare).toBeCloseTo(0.5, 2)
      expect(link.laterShare).toBeCloseTo(1, 2)
      expect(link.basis).toBe('inferred overlap')
    }
    expect(result.later.zoning.every(({ code }) => code === 'RT2')).toBe(true)
  })

  it('distinguishes consolidation, an unchanged PID, and an adopted exhibit', () => {
    expect(compareParcelLayers(daughters, parent, whole, '005287391').hasConsolidation).toBe(true)
    expect(compareParcelLayers(parent, parent, whole, '005287391').overlaps[0].basis).toBe('same PID')
    const result = compareParcelLayers(layer([], [whole], 'exhibit'), daughters, whole, null)
    expect(result.hasSplit).toBe(false)
    expect(result.overlaps.map((x) => x.basis)).toEqual(['exhibit overlap', 'exhibit overlap'])
  })

  it('preserves parcel, dates and overlays in public links', () => {
    const link = new URL(
      parcelComparisonLink(
        'https://example.com/PGMaps/bc-assessment?property=J00000DA41&parcelOverlay=zoning&scheduleJ=1',
        'exhibit',
        '2026-12-09T08:05:24Z',
      ),
    )
    expect(Object.fromEntries(link.searchParams)).toMatchObject({
      property: 'J00000DA41',
      parcelOverlay: 'zoning',
      scheduleJ: '1',
    })
    expect(readComparisonSelection(link.searchParams)).toEqual({
      open: true,
      from: 'exhibit',
      to: '2026-12-09T08:05:24Z',
    })
  })

  it('exports safe printable markup, sources and specific next evidence', () => {
    const review = parcelReviewItems('032592493', undefined)
    expect(review[0].nextEvidence).toContain('signed bylaw')
    expect(parcelReviewItems('032689306', undefined)[0].nextEvidence).toContain('registered subdivision plan')
    const input = {
      address: '<script>alert(1)</script>',
      pid: '032592493',
      share: 'https://example.com/compare',
      comparison: compareParcelLayers(parent, daughters, whole, null),
      review,
      clauses: [{ label: 'Bylaw 9436', url: 'https://example.com/bylaw#page=3' }],
      maps: ['data:image/png;base64,test', ''] as [string, string],
      madeAt: 'December 9, 2026',
    }
    // The page as the download writes it: the report's document through document-kit's own HTML writer.
    const report = parcelReportHtml({ writeHtml }, input)
    expect(report).not.toContain('<script>')
    expect(report).toContain('Next evidence')
    expect(report).toContain('bylaw#page=3')
    expect(report).toContain('data:image/png;base64,test')
    // One document in the shared report theme, the two observations side by side: only the first has a map here.
    const document = parcelReportDocument(input)
    expect(document.sections).toHaveLength(1)
    const sides = document.sections[0].body.find((block) => block.type === 'table')
    expect(sides?.type === 'table' && sides.rows[0].cells).toHaveLength(2)
    expect(report.match(/<img /g)).toHaveLength(1)
    expect(report).toContain('Open comparison in PGMaps')
    expect(report).toContain('Mapped overlaps')
  })
})
