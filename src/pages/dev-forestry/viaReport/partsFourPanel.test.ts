import { describe, expect, it } from 'vitest'

import { assessAtCapture } from '../via'
import { findDocumentFormat } from '../viaDocument/formats'
import { resolveViaDocument, type DocumentFacts, type DocumentViewpoint } from '../viaDocument/resolve'
import type { ReportBlock, ReportFigure } from './model'
import type { ReportContext } from './parts'
import { albersOf, viewAssessment } from './partsFourPanel'
import { assembleReport, REPORT_RECIPES } from './recipes'
import { findReportPart } from './registry'

// Made-up places and blocks; the shapes follow the four-panel reports (28, 29).
const vp = (over: Partial<DocumentViewpoint>): DocumentViewpoint => ({
  name: 'Lakeshore',
  n: '1',
  landform: 'Landform 1',
  objective: 'PR',
  areas: { landform: 40000, proposed: 600, nonVeg: 200, privateLand: 0, rock: 0 },
  sightlinePercent: 2,
  distanceKm: 3.2,
  lngLat: [-122.5, 53.1],
  elevationM: 900,
  bearingDeg: 120,
  hfovDeg: 70,
  blocks: [{ id: 'B1', status: 'visible', visiblePercent: 40 }],
  ...over,
})

/** A view rated away from the station: its group's step 4 on its own captured figure. */
const captured = (x: number): DocumentViewpoint['captured'] => ({
  x,
  retention: 'low',
  assessment: assessAtCapture({
    objectiveId: 'partial-retention',
    review: {
      ocular: { visibleness: 'difficult', scale: 'small', shape: 'natural' },
      design: {
        'force-lines': -1,
        'natural-character': 0,
        'edge-treatment': 0,
        position: -1,
        'number-size-spacing': 0,
      },
      roads: 1,
      retention: 'low',
    },
    xPercent: x,
    distanceMeters: 3200,
  }),
})

const FACTS: DocumentFacts = {
  project: 'the blocks',
  viewpoints: [
    vp({ name: 'Lakeshore', n: '1', captured: captured(2), review: { viewpointType: 3, duration: 'Sustained' } }),
    vp({ name: 'Highway pullout', n: '2', bearingDeg: 200, lngLat: [-122.55, 53.12], blocks: [] }),
  ],
}

const SHOT: ReportFigure = {
  view: 'Lakeshore',
  caption: 'x',
  dataUrl: 'data:image/png;base64,AA==',
  width: 400,
  height: 300,
}

function context(over: Partial<ReportContext> = {}): ReportContext {
  return {
    date: new Date('2026-11-14T12:00:00Z'),
    office: { evaluator: 'R. Planner', licensee: 'A licensee', district: 'A district' },
    blocks: [
      {
        name: 'B1',
        areaHa: 20,
        system: 'Clearcut',
        retentionPercent: null,
        partialCut: null,
        plannedHarvestYear: 2027,
      },
    ],
    landform: { name: 'Landform 1', objective: 'PR', vac: 'M', areaHa: 0, source: 'drawn in step 1' },
    inventory: null,
    inventoryRead: false,
    facts: FACTS,
    document: resolveViaDocument(findDocumentFormat('four-panel-gross')!, FACTS),
    assessment: null,
    review: null,
    breakdown: null,
    method: { terrain: 'the terrain', vegetation: 'VRI', eyeHeightM: 1.6 },
    measures: [],
    figures: [],
    ...over,
  }
}

const build = (id: string, ctx: ReportContext) => findReportPart(id)!.build(ctx)
const tables = (blocks: readonly ReportBlock[]) =>
  blocks.filter((b): b is Extract<ReportBlock, { kind: 'table' }> => b.kind === 'table')
const rowOf = (blocks: readonly ReportBlock[], label: string) =>
  tables(blocks)
    .flatMap((t) => t.rows)
    .find((row) => row[0].startsWith(label))

describe('four-panel VIA parts', () => {
  it('rate each viewpoint by its own step 4, and add Y up down its column', () => {
    const ctx = context()
    expect(viewAssessment(ctx, FACTS.viewpoints[0])).toBe(FACTS.viewpoints[0].captured!.assessment)
    expect(viewAssessment(ctx, FACTS.viewpoints[1])).toBeNull()
    const out = build('four-panel-summary-form', ctx)
    const header = tables(out.blocks)[0].columns
    expect(header).toEqual(['', 'VP 1: Lakeshore', 'VP 2: Highway pullout'])
    // Design −2, roads +1, retention 0: Y = −1, the multiplier 0.86.
    expect(rowOf(out.blocks, 'Road visibility')?.[1]).toContain('(+1)')
    expect(rowOf(out.blocks, 'Response to visual force lines')?.[1]).toBe('Good (−1)')
    expect(rowOf(out.blocks, 'Distance from the viewpoint')?.[1]).toBe('Moderate (0)')
    expect(rowOf(out.blocks, 'Design score, Y')?.[1]).toBe('−1')
    expect(rowOf(out.blocks, 'Design multiplier')?.[1]).toBe('0.86')
    expect(rowOf(out.blocks, 'Adjusted percent alteration')?.[1]).toBe('1.7%')
    expect(rowOf(out.blocks, 'Final VQO rating')?.[1]).toMatch(/^1: Well met$/)
    // A view no step 4 applies to stays blank and is listed, never guessed.
    expect(rowOf(out.blocks, 'Design score, Y')?.[2]).toBe('')
    expect(out.toComplete).toContain('Summary form, final rating (step 4): Highway pullout')
  })

  it('print one 11 × 17 sheet a viewpoint, four places two to a row, and nothing for a picture nobody gave', () => {
    const draft = build('four-panel-sheets', context({ draft: true }))
    const page = draft.blocks[0]
    expect(page.kind).toBe('figurePage')
    if (page.kind !== 'figurePage') return
    expect(page.paper).toBe('tabloid')
    expect(page.mainColumns).toBe(2)
    expect(page.main.map((slot) => slot.label)).toEqual([
      'Photography',
      'Rendering, bare earth',
      'Rendering, pre harvest',
      'Rendering, post harvest',
    ])
    // In a file a view with no picture at all has no sheet; each missing picture is listed.
    const file = build('four-panel-sheets', context())
    expect(file.blocks).toEqual([])
    expect(file.toComplete).toContain('Lakeshore: field photograph')
    // A photograph's render before harvest takes the before place.
    const withPhoto = build(
      'four-panel-sheets',
      context({
        images: {
          before: { Lakeshore: { ...SHOT, source: 'photo' } },
          beforeRender: { Lakeshore: { ...SHOT, caption: 'render' } },
        },
      }),
    )
    const sheet = withPhoto.blocks[0]
    expect(sheet.kind === 'figurePage' && sheet.main.map((slot) => slot.figure?.caption)).toEqual(['x', 'render'])
  })

  it('change only the wording for a harvest already made', () => {
    const planned = build('four-panel-summary-form', context())
    const made = build('four-panel-summary-form', context({ recipeOptions: { harvestPhase: 'harvested' } }))
    const label = (out: typeof planned) =>
      out.blocks.flatMap((b) => (b.kind === 'fields' ? b.rows.map((r) => r.label) : []))
    expect(label(planned)).toContain('Planned harvest year')
    expect(label(made)).toContain('Harvest year')
    expect(rowOf(made.blocks, 'Adjusted percent alteration')).toEqual(
      rowOf(planned.blocks, 'Adjusted percent alteration'),
    )
  })

  it('give BC Albers to the metre, blank without a place', () => {
    const { x, y } = albersOf({ lngLat: [-122.5, 53.1] })
    expect(Number(x)).toBeGreaterThan(1_000_000)
    expect(Number(y)).toBeGreaterThan(800_000)
    expect(x).toMatch(/^\d+$/)
    expect(albersOf({ lngLat: null })).toEqual({ x: '', y: '' })
  })

  it('assemble as a recipe in the reports’ order', () => {
    const recipe = REPORT_RECIPES.find((entry) => entry.id === 'four-panel-via')!
    expect(recipe.format).toBe('four-panel-gross')
    expect(recipe.figureStyle).toBe('bare-earth-landform-fill')
    const report = assembleReport(recipe, context({ draft: true }))
    const kinds = report.blocks.map((block) => block.kind)
    expect(kinds).toContain('figurePage')
  })
})
