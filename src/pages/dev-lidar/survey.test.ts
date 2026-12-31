import { expect, it } from 'vitest'
import {
  fileSurvey,
  processingRecommendation,
  publishedSurvey,
  regionSurvey,
  surveyTools,
  type SurveyReview,
} from './survey'
import type { AnalysisSummary } from './types'
import type { CopcBlock, CopcIndex } from '@pgmaps/geo-toolkit/point-clouds/copc-index'
const sourceHash = 'f5246f351e8d5923bf8a5dfddc0753032dbe8cb6e687ae58818cc701cb398ecf'
const summary = {
  source_sha256: sourceHash,
  source_points: 84608005,
  crs: 'EPSG:3157',
  vertical_datum: 'CGVD2013 (CGG2013)',
  resolution_m: 1,
  classification_counts: { 1: 78253302, 2: 4921625, 7: 146764, 12: 1286314 },
  observed_cells: 2285436,
  ground_observed_cells: 1446262,
  ground_interpolated_cells: 833618,
  ground_missing_cells: 5556,
  ground_supported_percent: 99.76,
  surface_cells_above_80m_excluded: 0,
} as unknown as AnalysisSummary

it('distinguishes measured, filled and unsupported terrain, including the earlier rounded-only manifest', () => {
  const s = publishedSurvey(summary).evidence
  expect(s.acquired).toBe('2024-07-13')
  const steps = processingRecommendation(publishedSurvey(summary), 'terrain').steps.join(' ')
  expect(steps).toContain('Terrain and slope only')
  expect(steps).toContain('bare-earth.tif')
  expect(steps).toContain('Terrain & watersheds')
  expect(s.coverage?.measured.percent).toBeCloseTo(63.28, 2)
  expect(s.coverage?.interpolated.percent).toBeCloseTo(36.48, 2)
  expect(s.coverage?.missing.cells).toBe(5556)
  expect(publishedSurvey({ ...summary, ground_missing_cells: 0 }).evidence.coverage).toBeUndefined()
  const old = { ...summary, observed_cells: undefined, ground_missing_cells: undefined }
  expect(publishedSurvey(old).evidence.coverage?.missing.cells).toBeNull()
  expect(publishedSurvey({ ...old, surface_cells_above_80m_excluded: 10 }).evidence.coverage).toBeUndefined()
})
it('reports only common complete index metadata, and can inspect a single source block', () => {
  const first: CopcBlock = {
    file: 'private/file.copc.laz',
    crs: 'private WKT',
    bytes: 5000,
    points: 10,
    classes: { 2: 10 },
    sourceHash,
    sourcePoints: 10,
    sha256: 'b'.repeat(64),
    writer: 'rust',
    horizontalEpsg: 3157,
    verticalEpsg: 6647,
    bounds: [1, 2, 3, 4],
    minimum: [1, 2, 3],
    maximum: [2, 3, 4],
  }
  const second = {
    ...first,
    classes: undefined,
    sourceHash: 'a'.repeat(64),
    verticalEpsg: undefined,
    writer: undefined,
  }
  const index: CopcIndex = { blockSize: 500, sources: 2, points: 20, bytes: 10000, files: [first, second] }
  const aggregate = regionSurvey(index, 1)
  expect(processingRecommendation(aggregate, 'streaming').checks.join(' ')).toMatch(/missing locally/)
  expect(aggregate.region).toMatchObject({ available: 1, blocks: 2, sources: 2 })
  expect(aggregate.region?.writer).toBeUndefined()
  expect(aggregate.evidence.classes).toBeUndefined()
  expect(aggregate.evidence.verticalDatum).toBeUndefined()
  expect(aggregate.evidence.acquired).toBeUndefined()
  const review = regionSurvey(index, 1, first)
  expect(review.evidence).toMatchObject({
    crs: 'EPSG:3157',
    verticalDatum: 'EPSG:6647',
    points: 10,
    classes: { 2: 10 },
  })
  expect(JSON.stringify(review)).not.toMatch(/private|bounds|minimum|maximum/)
})
it('exposes read-only, scoped WebMCP tools with separate results and strict goals', () => {
  const published = publishedSurvey(summary)
  const [inspect, plan] = surveyTools(published)
  const opts = { signal: new AbortController().signal }
  for (const goal of ['terrain', 'streaming', 'canopy', 'buildings'] as const)
    expect(plan.execute({ goal }, opts)).toEqual({ scope: 'published', ...processingRecommendation(published, goal) })
  expect(processingRecommendation(published, 'terrain').steps.join(' ')).toMatch(/rs_tile.*Whitebox/)
  expect(processingRecommendation(published, 'streaming').steps.join(' ')).toMatch(/PDAL.*--copc-writer rust/)
  expect(inspect.annotations?.readOnlyHint).toBe(true)
  const copy = inspect.execute({}, opts) as SurveyReview
  Object.assign(copy.evidence.classes!, { 2: 0 })
  expect(published.evidence.classes?.['2']).toBe(4921625)
  expect(() => inspect.execute({ url: 'secret' }, opts)).toThrow()
  expect(plan.execute({ goal: 'buildings' }, opts)).toMatchObject({
    scope: 'published',
    checks: expect.arrayContaining([expect.stringMatching(/No building class/)]),
  })
  for (const args of [{ goal: 'constructor' }, { goal: 'streaming', file: 'secret' }, {}, { goal: 'write' }])
    expect(() => plan.execute(args, opts)).toThrow()
  expect(() => inspect.execute({}, { signal: AbortSignal.abort() })).toThrow()
  const header = {
    file: 'private.laz',
    version: '1.2',
    format: 3,
    copc: false,
    compressed: true,
    epsg: null,
    points: 300,
    crsRecords: ['private'],
  }
  const file = fileSurvey(header, 1000)
  expect(processingRecommendation(file, 'buildings').steps.join(' ')).toContain('separately')
  expect(processingRecommendation(file, 'terrain').steps.join(' ')).not.toContain('rs_tile')
  expect(JSON.stringify(file)).not.toContain('private')
  expect(file.evidence.classes).toBeUndefined()
  expect(file.las).toMatchObject({ version: '1.2', pointFormat: 3 })
  expect(surveyTools(file)[1].execute({ goal: 'canopy' }, opts)).toMatchObject({
    checks: expect.arrayContaining([expect.stringMatching(/histogram/)]),
  })
})

it('checks regional writer prerequisites on the original header and skips conversion for COPC', () => {
  const header = { version: '1.4', format: 6, copc: false, compressed: true, epsg: 3157, points: 2 ** 32 - 1 }
  const checks = (change: Partial<typeof header> & { originalRow?: boolean }) => {
    const file = fileSurvey({ ...header, ...change }, 1000)
    const plan = processingRecommendation(file, 'streaming')
    expect(surveyTools(file)[1].execute({ goal: 'streaming' }, { signal: new AbortController().signal })).toEqual({
      scope: 'file',
      ...plan,
    })
    return plan.checks.join(' ')
  }
  for (const format of [6, 7, 8]) expect(checks({ format })).not.toMatch(/regional export/i)
  expect(checks({ version: '1.2', format: 0 })).toContain('LAS 1.2 point format 0')
  expect(checks({ format: 9 })).toContain('format 6, 7 or 8')
  expect(checks({ originalRow: true })).toContain('already has original_row')
  expect(checks({ points: 2 ** 32 })).toContain('Split a copy')
  expect(checks({ epsg: 4326 })).toContain('projected EPSG code in metres')
  expect(checks({ copc: true, originalRow: true })).not.toMatch(/regional export/i)
})
