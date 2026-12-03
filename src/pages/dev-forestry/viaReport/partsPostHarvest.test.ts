import { describe, expect, it } from 'vitest'

import { VIA_RATINGS, type ViaRatingId } from '../via'
import { findDocumentFormat } from '../viaDocument/formats'
import { resolveViaDocument, type DocumentFacts, type DocumentViewpoint } from '../viaDocument/resolve'
import { reportMarkdown } from './html'
import type { ReportBlock, ReportFigure } from './model'
import type { ReportContext } from './parts'
import { findReportPart } from './registry'
import { assembleReport, findReportRecipe, partContext } from './recipes'

// Made-up names, places and figures; the shapes follow the post-harvest four-panel report (30).
const vp = (over: Partial<DocumentViewpoint>): DocumentViewpoint => ({
  name: 'North Shore',
  landform: 'Landform 1',
  objective: 'R',
  areas: { landform: 50000, proposed: 400, nonVeg: 100, privateLand: 0, rock: 0 },
  sightlinePercent: 1,
  distanceKm: 2.1,
  lngLat: [-121.5, 52.25],
  bearingDeg: 80,
  hfovDeg: 60,
  blocks: [{ id: 'Z9', status: 'visible', visiblePercent: 40 }],
  ...over,
})

const FACTS: DocumentFacts = {
  project: 'the harvested block',
  viewpoints: [vp({ name: 'North Shore', n: '1' }), vp({ name: 'Bay Point', n: '2', bearingDeg: 120 })],
}

const picture = (view: string): ReportFigure => ({
  view,
  caption: view,
  dataUrl: 'data:image/png;base64,',
  width: 4,
  height: 3,
})

function context(over: Partial<ReportContext> = {}, facts: DocumentFacts = FACTS): ReportContext {
  return {
    date: new Date('2026-11-20T12:00:00Z'),
    office: { evaluator: 'A. Reviewer', referenceDocument: 'Made-up earlier assessment, 2019' },
    blocks: [
      {
        name: 'Z9',
        areaHa: 40.25,
        system: 'Clearcut',
        retentionPercent: null,
        partialCut: null,
        plannedHarvestYear: 2026,
      },
    ],
    landform: { name: 'Landform 1', objective: 'R', vac: 'M', areaHa: 0, source: 'drawn in step 1' },
    inventory: null,
    inventoryRead: false,
    facts,
    document: resolveViaDocument(findDocumentFormat('four-panel-gross')!, facts),
    assessment: null,
    review: null,
    breakdown: null,
    method: { terrain: 'the terrain', vegetation: 'VRI', eyeHeightM: 1.6 },
    measures: [],
    figures: [],
    ...over,
  }
}

const RECIPE = findReportRecipe('four-panel-post-harvest')!
/** A part built as the post-harvest recipe builds it: its parts and options laid over the context. */
const build = (id: string, ctx: ReportContext) => findReportPart(id)!.build(partContext(RECIPE, ctx))
const printed = (blocks: readonly ReportBlock[]) => JSON.stringify(blocks)

describe('the post-harvest recipe', () => {
  it('extends the four-panel report, worded for a harvest, with the baseline and the harvest’s completion', () => {
    expect(RECIPE.options?.harvestPhase).toBe('harvested')
    expect(RECIPE.sources).toEqual(['30'])
    expect(RECIPE.format).toBe('four-panel-gross')
    const before = findReportRecipe('four-panel-via')!
    expect(RECIPE.parts.filter((id) => id !== 'baseline-assessment' && id !== 'harvest-confirmation')).toEqual(
      before.parts,
    )
    const at = (id: string) => RECIPE.parts.indexOf(id)
    expect(at('baseline-assessment')).toBe(at('viewpoint-selection') + 1)
    expect(at('harvest-confirmation')).toBe(at('block-discussion') + 1)
  })

  it('assembles from a made-up case', () => {
    const report = assembleReport(RECIPE, context({ figures: [picture('North Shore')] }))
    const md = reportMarkdown(report)
    expect(md).toContain('Baseline assessment')
    expect(md).toContain('Harvest completion')
    expect(md).toContain('Post-harvest visual impact assessment: Z9')
  })
})

describe('baseline-assessment', () => {
  it('names the earlier assessment and sets each viewpoint beside the earlier ones, blank until given', () => {
    const out = build('baseline-assessment', context())
    const text = printed(out.blocks)
    expect(text).toContain('Made-up earlier assessment, 2019')
    const table = out.blocks.find((b) => b.kind === 'table') as Extract<ReportBlock, { kind: 'table' }>
    expect(table.rows).toEqual([
      ['VP 1: North Shore', '050°–110°', '52.25000, -121.50000', '', ''],
      ['VP 2: Bay Point', '090°–150°', '52.25000, -121.50000', '', ''],
    ])
    expect(out.toComplete).toEqual([
      'Baseline: changes to the blocks since the earlier assessment, or none (Report details)',
      'Baseline: the earlier assessment’s viewpoint nearest each of North Shore and Bay Point, and whether it shows the same view (the view’s row, Record, Against an earlier assessment)',
    ])
  })

  it('prints the reviewer’s changes and each view’s earlier viewpoint once given, and lists only what is left', () => {
    const [north, bay] = FACTS.viewpoints
    const facts = {
      ...FACTS,
      viewpoints: [
        {
          ...north,
          review: { ...north.review, earlierViewpoint: 'VP 2', sameAsEarlier: 'Yes, the same place and view' },
        },
        bay,
      ],
    }
    const out = build(
      'baseline-assessment',
      context({ office: { referenceDocument: 'Made-up earlier assessment, 2019', baselineChanges: 'None' } }, facts),
    )
    const rows = out.blocks.flatMap((b) => (b.kind === 'fields' ? b.rows : []))
    expect(rows[1]).toMatchObject({ value: 'None' })
    const table = out.blocks.find((b) => b.kind === 'table') as Extract<ReportBlock, { kind: 'table' }>
    expect(table.rows[0].slice(3)).toEqual(['VP 2', 'Yes, the same place and view'])
    expect(out.toComplete).toEqual([
      'Baseline: the earlier assessment’s viewpoint nearest Bay Point, and whether it shows the same view (the view’s row, Record, Against an earlier assessment)',
    ])
  })

  it('prints the earlier assessment blank and lists it when the office fields have none', () => {
    const out = build('baseline-assessment', context({ office: {} }))
    const rows = out.blocks.flatMap((b) => (b.kind === 'fields' ? b.rows : []))
    expect(rows[0]).toMatchObject({ label: 'Earlier assessment, before harvest', value: null })
    expect(out.toComplete?.[0]).toContain('the earlier assessment, before harvest')
  })

  it('has no table without a viewpoint', () => {
    const facts = { ...FACTS, viewpoints: [] }
    const out = build('baseline-assessment', context({}, facts))
    expect(out.blocks.some((b) => b.kind === 'table')).toBe(false)
    expect(out.toComplete).toContain('Baseline: save a viewpoint to set beside the earlier assessment’s')
  })
})

describe('harvest-confirmation', () => {
  it('prints the reviewer’s completion record from Report details', () => {
    const office = {
      harvestCompletedOn: '19 August 2026',
      harvestConfirmedBy: 'Field staff',
      harvestShapeSource: 'Final permit shape',
    }
    const out = build('harvest-confirmation', context({ office }))
    const rows = out.blocks.flatMap((b) => (b.kind === 'fields' ? b.rows : []))
    expect(rows.slice(3).map((row) => row.value)).toEqual(['19 August 2026', 'Field staff', 'Final permit shape'])
    expect(out.toComplete?.some((item) => item.startsWith('Harvest:'))).toBe(false)
  })

  it('prints the harvest year and area, and each photograph’s own date', () => {
    const images = {
      before: {
        'North Shore': { ...picture('North Shore'), source: 'photo' as const, takenOn: '2026-08-26' },
        'Bay Point': { ...picture('Bay Point'), source: 'render' as const },
      },
    }
    const out = build('harvest-confirmation', context({ images }))
    const rows = out.blocks.flatMap((b) => (b.kind === 'fields' ? b.rows : []))
    const value = (label: string) => rows.find((row) => row.label === label)?.value
    expect(value('Blocks harvested')).toBe('Z9')
    expect(value('Harvest year')).toBe('2026')
    expect(value('Harvested area, as mapped')).toBe('40.3 ha')
    expect(value('Date harvesting was completed')).toBeNull()
    const table = out.blocks.find((b) => b.kind === 'table') as Extract<ReportBlock, { kind: 'table' }>
    expect(table.rows).toEqual([
      ['VP 1: North Shore', 'Field photograph', 'August 26, 2026'],
      ['VP 2: Bay Point', 'None: render only', ''],
    ])
    expect(printed(out.blocks)).toContain('The field photographs were taken on August 26, 2026.')
    expect(out.toComplete).toEqual([
      'Harvest: date harvesting was completed',
      'Harvest: completion confirmed by',
      'Harvest: source of the harvested block shapes',
      'Bay Point: field photograph taken after harvest',
    ])
  })

  it('never assumes a year or a photograph’s date', () => {
    const images = { before: { 'North Shore': { ...picture('North Shore'), source: 'photo' as const } } }
    const blocks = [{ name: 'Z9', areaHa: 12, system: 'Clearcut', retentionPercent: null, partialCut: null }]
    const out = build('harvest-confirmation', context({ images, blocks }))
    const rows = out.blocks.flatMap((b) => (b.kind === 'fields' ? b.rows : []))
    expect(rows.find((row) => row.label === 'Harvest year')?.value).toBeNull()
    expect(out.toComplete).toContain('Harvest: harvest year')
    expect(out.toComplete).toContain('North Shore: the date the photograph was taken')
    expect(printed(out.blocks)).not.toContain('were taken on')
  })
})

describe('the four-panel parts under the harvested option', () => {
  it('word the summary form, the sheets and the declaration for a harvest', () => {
    const ctx = context({ figures: [picture('North Shore')] })
    const form = printed(build('four-panel-summary-form', ctx).blocks)
    expect(form).toContain('Harvest year')
    expect(form).toContain('Harvested area')
    expect(form).toContain('does the harvest meet the established VQO')
    const sheets = build('four-panel-sheets', ctx).blocks
    expect(sheets[0]).toMatchObject({ kind: 'figurePage', title: 'Post-harvest visual impact assessment: Z9' })
    expect(printed(sheets)).toContain('"label":"Harvested"')
    expect(printed(build('four-panel-declaration', ctx).blocks)).toContain('Ground harvested beyond the mapped shapes')
  })

  it('keeps the planned wording without the option', () => {
    const before = findReportRecipe('four-panel-via')!
    const ctx = partContext(before, context({ figures: [picture('North Shore')] }))
    const form = printed(findReportPart('four-panel-summary-form')!.build(ctx).blocks)
    expect(form).toContain('Planned harvest year')
    const sheets = findReportPart('four-panel-sheets')!.build(ctx).blocks
    expect(sheets[0]).toMatchObject({ title: 'Visual impact assessment: Z9' })
  })

  it('answers No and rates 4 where a viewpoint does not meet the objective', () => {
    const rated = (id: ViaRatingId) => ({ id, ...VIA_RATINGS[id] })
    const met = rated('well-met')
    const notMet = rated('not-met')
    const judged = (classId: string, rating: ReturnType<typeof rated>) =>
      ({
        x: 1,
        assessment: {
          ocular: { classId },
          design: {},
          designTotal: 0,
          roads: 0,
          retentionFactor: 0,
          y: 0,
          adjusted: { percent: 1, classId },
          rating,
        },
        retention: null,
      }) as unknown as DocumentViewpoint['captured']
    const facts: DocumentFacts = {
      ...FACTS,
      viewpoints: [
        vp({ name: 'North Shore', n: '1', captured: judged('retention', met) }),
        vp({ name: 'Bay Point', n: '2', captured: judged('partial-retention', notMet) }),
      ],
    }
    const out = build('four-panel-summary-form', context({}, facts))
    const summary = out.blocks.find((b) => b.kind === 'table' && b.title === 'VIA summary') as Extract<
      ReportBlock,
      { kind: 'table' }
    >
    expect(summary.rows.find((row) => row[0].startsWith('Does it achieve'))).toEqual([
      'Does it achieve the basic definition of the EVQO?',
      'Yes',
      'No',
    ])
    expect(summary.rows.find((row) => row[0].startsWith('Final VQO rating'))).toEqual([
      'Final VQO rating (1–5)',
      '1: Well met',
      '4: Not met',
    ])
    const overall = out.blocks.at(-1) as Extract<ReportBlock, { kind: 'fields' }>
    expect(overall.rows[0].value).toBe('No')
  })
})
