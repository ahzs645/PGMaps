import * as kit from 'document-kit'
import { writeDocx } from 'document-kit/docx'
import * as jspdf from 'jspdf'
import { describe, expect, it } from 'vitest'

import { assessAtCapture } from '../via'
import { findDocumentFormat } from '../viaDocument/formats'
import { resolveViaDocument, type DocumentFacts, type DocumentViewpoint } from '../viaDocument/resolve'
import type { ReportBlock, ReportFigure } from './model'
import type { ReportContext } from './parts'
import { reportHtml } from './html'
import { table2Range } from '../via'
import { VISUAL_QUALITY_CLASSES } from '../vqo'
import { CLASS_GUIDE_COLORS } from './matrices'
import { albersOf, sheetHead, viewAssessment, viewDistanceText, vqoDefinitions } from './partsFourPanel'
import { reportPdf } from './pdf'
import { assembleReport, REPORT_RECIPES } from './recipes'
import { findReportPart } from './registry'
import { reportDocx } from './word'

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

/** A real 4 × 4 RGB PNG, so jsPDF and the Word writer embed it. */
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEUlEQVR4nGNomLAAjhiI4wAAvFIbAYNA45MAAAAASUVORK5CYII='
const pic = (caption: string, over: Partial<ReportFigure> = {}): ReportFigure => ({
  view: 'Lakeshore',
  caption,
  dataUrl: PNG,
  width: 4,
  height: 4,
  ...over,
})

/** A field photograph, as the before place takes it. */
const photo = (caption: string) => ({ ...pic(caption), source: 'photo' as const })

describe('four-panel VIA options and report details', () => {
  it('print the mapping sign-off and the render method from Report details, and list only what is blank', () => {
    const blankSignOff = build('sign-off-mapping', context())
    expect(blankSignOff.toComplete?.join(' ')).toMatch(/name, signature and date/)
    const given = context({
      office: {
        evaluator: 'R. Planner',
        mapper: 'A. Mapper',
        mapperDesignation: 'RFT',
        renderMethod: 'a made-up renderer on 1 m terrain',
      },
    })
    const signOff = build('sign-off-mapping', given)
    expect(JSON.stringify(signOff.blocks)).toContain('A. Mapper')
    expect(JSON.stringify(signOff.blocks)).toContain('RFT')
    expect(signOff.toComplete?.join(' ')).not.toMatch(/name, signature/)
    const declaration = build('four-panel-declaration', given)
    expect(JSON.stringify(declaration.blocks)).toContain(
      'Rendering method, as recorded: a made-up renderer on 1 m terrain.',
    )
    expect(JSON.stringify(build('four-panel-declaration', context()).blocks)).not.toContain('as recorded')
  })

  it('add the established or supplemental column only when a view says which', () => {
    const plain = build('viewpoint-selection', context())
    expect(tables(plain.blocks).flatMap((t) => t.columns)).not.toContain('Established or supplemental')
    const facts: DocumentFacts = {
      ...FACTS,
      viewpoints: [{ ...FACTS.viewpoints[0], review: { standing: 'Established' } }, FACTS.viewpoints[1]],
    }
    const marked = build('viewpoint-selection', context({ facts }))
    const table = tables(marked.blocks).find((t) => t.columns.includes('Established or supplemental'))!
    const at = table.columns.indexOf('Established or supplemental')
    expect(table.rows.map((row) => row[at])).toEqual(['Established', ''])
  })

  it('list each viewpoint’s viewing details from its own camera and the run', () => {
    const out = build('viewing-details', context())
    const table = tables(out.blocks)[0]
    // No view kept a lens: its column is left out, never printed empty.
    expect(table.columns).toEqual(['Viewpoint', 'View direction', 'Field of view', 'Elevation', 'Distance'])
    expect(table.rows.map((row) => row[0])).toEqual(['VP 1: Lakeshore', 'VP 2: Highway pullout'])
    expect(table.rows[0][2]).toBe('70°')
    expect(table.rows[0][3]).toBe('900 m')
    // One view with a lens keeps the column; no view with an elevation drops it.
    const lensed = {
      ...FACTS,
      viewpoints: [{ ...FACTS.viewpoints[0], lensMm: 35, elevationM: null }, FACTS.viewpoints[1]],
    }
    const unraised = { ...FACTS, viewpoints: lensed.viewpoints.map((v) => ({ ...v, elevationM: null })) }
    const other = tables(build('viewing-details', context({ facts: unraised })).blocks)[0]
    expect(other.columns).toEqual(['Viewpoint', 'View direction', 'Field of view', 'Focal length', 'Distance'])
    expect(other.rows.map((row) => row[3])).toEqual(['35 mm', ''])
    expect(build('viewing-details', context({ facts: { ...FACTS, viewpoints: [] } })).blocks).toEqual([])
  })

  it('take the bare-earth place from a render only when asked, never the analysis figure in its stead', () => {
    const images = {
      before: { Lakeshore: photo('photo') },
      bareEarth: { Lakeshore: pic('bare earth') },
    }
    const slot = (ctx: ReportContext) => {
      const page = build('four-panel-sheets', ctx).blocks[0]
      return page?.kind === 'figurePage' ? page.main.find((s) => s.label === 'Rendering, bare earth') : undefined
    }
    expect(slot(context({ images, recipeOptions: { bareEarth: 'render' } }))?.figure?.caption).toBe('bare earth')
    // Without the option the place takes the analysis figure, never the render.
    expect(slot(context({ images }))?.figure?.caption).not.toBe('bare earth')
    // Asked for and missing, the render is listed, and nothing stands in for it.
    const missing = build(
      'four-panel-sheets',
      context({ images: { before: images.before }, recipeOptions: { bareEarth: 'render' } }),
    )
    expect(missing.toComplete).toContain('Lakeshore: bare-earth render (open the road view, then build the report)')
  })

  it('put the facts in a band above the sheet when asked, and draw it in every format', async () => {
    const images = {
      before: { Lakeshore: photo('photo') },
      bareEarth: { Lakeshore: pic('bare earth') },
      beforeRender: { Lakeshore: pic('before') },
    }
    const side = build('four-panel-sheets', context({ images })).blocks[0]
    expect(side.kind === 'figurePage' && side.factsBand).toBeFalsy()
    const recipe = REPORT_RECIPES.find((entry) => entry.id === 'four-panel-via')!
    const ctx = context({ images, recipeOptions: { sheetFacts: 'band', bareEarth: 'render' } })
    const band = build('four-panel-sheets', ctx).blocks[0]
    expect(band.kind === 'figurePage' && band.factsBand).toBe(true)
    const report = assembleReport(recipe, {
      ...ctx,
      recipeOptions: { ...recipe.options, sheetFacts: 'band', sheetDefinitions: false },
    })
    const html = reportHtml(report, null)
    expect(html).toContain('vf-facts-band')
    expect(reportPdf(report, null, jspdf, { compress: false }).byteLength).toBeGreaterThan(1000)
    const word = await reportDocx(
      report,
      null,
      { imageInfo: kit.imageInfo, writeDocx },
      { created: '2026-11-16T00:00:00Z' },
    )
    expect(word.byteLength).toBeGreaterThan(1000)
  })

  it('put 28 to 30’s head and VQO definitions on the four-panel recipes’ sheets, and on no other recipe by default', () => {
    for (const id of ['four-panel-via', 'four-panel-post-harvest'])
      expect(REPORT_RECIPES.find((entry) => entry.id === id)!.options).toMatchObject({
        bareEarth: 'render',
        sheetFacts: 'reference',
        sheetDefinitions: true,
        mapViewpoints: 'reference',
        mapTables: true,
      })
    for (const recipe of REPORT_RECIPES.filter((entry) => !entry.id.startsWith('four-panel'))) {
      expect(recipe.options?.sheetFacts, recipe.id).not.toBe('reference')
      expect(recipe.options?.sheetDefinitions, recipe.id).toBeFalsy()
      expect(recipe.options?.mapViewpoints, recipe.id).not.toBe('reference')
      expect(recipe.options?.mapTables, recipe.id).toBeFalsy()
    }
    const images = { before: { Lakeshore: photo('photo') } }
    const plain = build('four-panel-sheets', context({ images })).blocks[0]
    expect(plain.kind === 'figurePage' && (plain.head ?? plain.definitions)).toBeFalsy()
  })

  it('fill the sheet head from the run, the view’s camera, the scene and step 4, a value nobody gave blank and listed', () => {
    const lakeshore = vp({
      ...FACTS.viewpoints[0],
      groundElevationM: 898.6,
      pitchDeg: -2.4,
      otherLandforms: [
        {
          landform: 'Landform 1a',
          objective: 'PR',
          areas: { landform: 10000, proposed: 300, nonVeg: 100 },
          blocks: ['B1'],
        },
      ],
    })
    const facts = { ...FACTS, viewpoints: [lakeshore, FACTS.viewpoints[1]] }
    const ctx = context({ facts, document: resolveViaDocument(findDocumentFormat('four-panel-gross')!, facts) })
    const { head, missing } = sheetHead(ctx, lakeshore)
    expect(head.title).toBe('A licensee - A district : B1')
    expect(head.viewpoint).toBe('Viewpoint: 1')
    expect(head.groups.map((g) => g.title)).toEqual([
      'Viewpoint',
      'Analysis Parameters',
      'Objective\\Outcome',
      'Disturbance Details',
      'Analysis Summary',
    ])
    expect(head.groups[0].sideLabel).toBe('Viewpoint')
    const value = (label: string) => head.groups.flatMap((g) => g.rows ?? []).find((row) => row.label === label)?.value
    expect(value('Latitude')).toBe('53.100000')
    expect(value('Longitude')).toBe('-122.500000')
    expect(value('Elevation')).toBe('899 m')
    expect(value('Camera Elevation')).toBe('900 m')
    expect(value('Camera Pitch')).toBe('−2.4° below level')
    expect(value('View Distance')).toBe('Midground, 1.0–5.0 km (3.2 km)')
    expect(value('View Duration')).toBe('Sustained')
    expect(value('Viewpoint Type')).toBe('3')
    expect(value('FOV')).toBe('70°')
    expect(value('EVQO')).toBe('Partial Retention (PR)')
    // Pixels from the class pass, the two alteration figures the run's X and step 4's adjustment, apart.
    expect(value('Existing Disturbance')).toBe('200 px')
    expect(value('Total Disturbance')).toBe('800 px')
    expect(value('Landscape Total Units')).toBe('40000 px')
    expect(value('Non-adjusted Alteration')).toBe('2.0%')
    expect(value('Final Alteration')).toBe(`${lakeshore.captured!.assessment.adjusted!.percent.toFixed(1)}%`)
    const strong = head.groups[4].rows!.filter((row) => row.strong).map((row) => row.label)
    expect(strong).toEqual(['Non-adjusted Alteration', 'Final Alteration'])
    // Only the landform units the class pass counted, never rows of zeros.
    const table = head.groups[3].table!
    expect(table.columns).toEqual(['Landform Units', 'Existing', 'Proposed', '%'])
    expect(table.rows.map((row) => row.slice(0, 3))).toEqual([
      ['Landform 1', '200', '600'],
      ['Landform 1a', '100', '300'],
    ])
    expect(table.rows[0][3]).toBe(`${ctx.document.viewpoints.find((v) => v.name === 'Lakeshore')!.printed!.percent}%`)
    // Nobody gave the importance: blank on the sheet, named in the list.
    expect(value('Viewpoint Importance')).toBeNull()
    expect(missing.join(' ')).toContain('Viewpoint Importance')

    // No class pass: the pixel cells blank, the sightline figure still the non-adjusted alteration.
    const bare = vp({ name: 'Bare', areas: null, sightlinePercent: 3.25 })
    const noPass = sheetHead(context(), bare).head
    const of = (label: string) => noPass.groups.flatMap((g) => g.rows ?? []).find((r) => r.label === label)?.value
    expect(of('Existing Disturbance')).toBeNull()
    expect(of('Pixel Alteration')).toBeNull()
    expect(of('Non-adjusted Alteration')).toBe('3.3%')
    expect(noPass.groups[3].table!.rows[0]).toEqual(['Landform 1', '', '', ''])
    expect(noPass.groups[3].note).toContain('No class pass')

    // No licensee or district: the title keeps the blocks, and both are listed.
    const office = sheetHead(context({ office: {} }), lakeshore)
    expect(office.head.title).toBe('B1')
    expect(office.missing.join(' ')).toMatch(/licensee.*district/)
  })

  it('read the definitions table’s ranges, wording and colours from the page’s own tables', () => {
    const defs = vqoDefinitions()
    expect(defs.columns).toEqual(['Visual Quality Objective', 'Perspective View Percentage', 'Definition'])
    expect(defs.rows.map((row) => row.cells[0])).toEqual(
      VISUAL_QUALITY_CLASSES.map((entry) => table2Range(entry.id).label),
    )
    expect(defs.rows.map((row) => row.cells[1])).toEqual(VISUAL_QUALITY_CLASSES.map((entry) => entry.description))
    expect(defs.rows.map((row) => row.color)).toEqual(
      ['P', 'R', 'PR', 'M', 'MM'].map((c) => CLASS_GUIDE_COLORS[c as 'P']),
    )
    expect(defs.footnote).toMatch(/^Numerical Assessment values are solely an indication/)
    expect(viewDistanceText(0.4)).toBe('Foreground, 0.0–1.0 km (0.4 km)')
    expect(viewDistanceText(14)).toBe('Beyond 12 km, over 12.0 km (14.0 km)')
    expect(viewDistanceText(null)).toBe('')
  })

  it('draw the head and the definitions in the HTML, the PDF and the Word file', async () => {
    const images = {
      before: { Lakeshore: photo('photo') },
      bareEarth: { Lakeshore: pic('bare earth') },
      beforeRender: { Lakeshore: pic('before') },
    }
    const recipe = REPORT_RECIPES.find((entry) => entry.id === 'four-panel-via')!
    const report = assembleReport(recipe, { ...context({ images }), recipeOptions: recipe.options })
    const page = report.blocks.find((b) => b.kind === 'figurePage')
    expect(page?.kind === 'figurePage' && page.head?.viewpoint).toBe('Viewpoint: 1')
    expect(page?.kind === 'figurePage' && page.definitions?.rows).toHaveLength(5)
    const html = reportHtml(report, null)
    expect(html).toContain('vf-head-bar')
    expect(html).toContain('vf-defs')
    expect(html).toContain('Disturbance Details')
    expect(html).not.toContain('class="vf-facts-band"')
    const pdf = reportPdf(report, null, jspdf, { compress: false })
    const text = new TextDecoder('latin1').decode(pdf)
    expect(text).toContain('Analysis Summary')
    expect(text).toContain('Numerical Assessment values')
    expect(text).toContain('Preservation \\(P\\)')
    const word = await reportDocx(
      report,
      null,
      { imageInfo: kit.imageInfo, writeDocx },
      { created: '2026-11-16T00:00:00Z' },
    )
    expect(word.byteLength).toBeGreaterThan(1000)
  })

  it('print the objective to meet on the cover of a four-panel report only', () => {
    const fourPanel = REPORT_RECIPES.find((entry) => entry.id === 'four-panel-via')!
    const cover = (recipe: typeof fourPanel) =>
      JSON.stringify(assembleReport(recipe, context({ draft: true })).blocks.slice(0, 6))
    expect(cover(fourPanel)).toContain('VQO to meet')
    const plain = REPORT_RECIPES.find((entry) => entry.id === 'appendix-1-report')!
    expect(cover(plain)).not.toContain('VQO to meet')
  })
})
