import { describe, expect, it } from 'vitest'

import { findDocumentFormat } from '../viaDocument/formats'
import { resolveViaDocument, type DocumentFacts } from '../viaDocument/resolve'
import { reportHtml, reportMarkdown } from './html'
import { extraBlockHtml, FIGURES_CSS } from './htmlFigures'
import type { AssembledReport, ReportBlock, ReportFigure } from './model'
import type { ReportContext, ReportImages } from './parts'
import {
  andList,
  FIGURE_PARTS,
  figurePagesPart,
  figureWording,
  firstFigureNumber,
  DEFAULT_FIGURE_WORDING,
  photoDate,
  SIMULATION_DISCLAIMER,
} from './partsFigures'

const viewpoint = (name: string): DocumentFacts['viewpoints'][number] => ({
  name,
  landform: 'Landform 1',
  objective: 'PR',
  inventory: null,
  areas: { landform: 10000, proposed: 300, nonVeg: 0, privateLand: 0, rock: 0 },
  sightlinePercent: 3.1,
  distanceKm: 2.6,
  hfovDeg: 39.6,
  lensMm: 50,
  lngLat: [-122.5, 53.9],
  blocks: [{ id: 'X1', status: 'visible', visiblePercent: 40 }],
})

const picture = (view: string, caption = view): ReportFigure => ({
  view,
  caption,
  dataUrl: `data:image/png;base64,${view.replace(/\W/g, '')}`,
  width: 300,
  height: 200,
})

function context(formatId: string, names: string[], over: Partial<ReportContext> = {}): ReportContext {
  const facts: DocumentFacts = { project: 'Block X1', viewpoints: names.map(viewpoint) }
  return {
    date: new Date('2026-11-14T12:00:00Z'),
    office: { licence: 'A00000', cuttingPermit: '7' },
    blocks: [
      { name: 'X1', areaHa: 12, system: 'Clearcut', retentionPercent: null, partialCut: null },
      { name: 'X2', areaHa: 8, system: 'Clearcut', retentionPercent: null, partialCut: null },
    ],
    landform: null,
    inventory: null,
    inventoryRead: false,
    facts,
    document: resolveViaDocument(findDocumentFormat(formatId)!, facts),
    assessment: null,
    review: null,
    breakdown: null,
    method: { terrain: 'AWS Open Data terrain', vegetation: 'VRI', eyeHeightM: 1.6 },
    measures: [],
    figures: names.map((name) => picture(name, `${name} analysis sheet`)),
    recipeParts: ['overview-map', 'overhead-renders', 'ea-figure-pages', 'photo-simulation-pairs'],
    ...over,
  }
}

const allImages = (names: string[]): ReportImages => ({
  overviewMap: {
    ...picture('overview'),
    map: { legend: [{ label: 'Proposed block', color: '#ff0000' }], scale: '1:50,000', northUp: true },
  },
  regionalMap: picture('regional'),
  locationMaps: Object.fromEntries(names.map((name) => [name, picture(`location ${name}`)])),
  before: Object.fromEntries(
    names.map((name, i) => [name, { ...picture(`before ${name}`), source: i ? 'render' : 'photo' }]),
  ),
  overhead: [picture('overhead'), picture('oblique 1', 'Oblique X1'), picture('oblique 2', 'Oblique X2')],
})

const part = (id: string) => FIGURE_PARTS.find((p) => p.id === id)!
const kinds = (blocks: ReportBlock[]) => blocks.map((b) => b.kind)
const report = (blocks: ReportBlock[]): AssembledReport => ({
  id: 'sample',
  title: 'Visual Aesthetics',
  subtitle: 'A00000 CP 7',
  sources: ['26'],
  blocks,
  toComplete: [],
  footer: 'footer',
  layout: { paper: 'letter', cover: false, contents: false },
})

describe('figure parts', () => {
  it('register seven parts with their own ids', () => {
    expect(FIGURE_PARTS.map((p) => p.id)).toEqual([
      'simulation-pages',
      'overview-map',
      'overview-sheet',
      'overhead-renders',
      'ea-figure-pages',
      'photo-simulation-pairs',
      'viewpoint-sections',
    ])
  })

  it('number figures in the order the recipe lists the figure parts', () => {
    const names = ['Lakeshore', 'Ridge road']
    const ctx = context('referral-panoramas', names, { images: allImages(names) })
    expect(firstFigureNumber(ctx, 'overview-map')).toBe(1)
    // One overhead render and one figure for both obliques.
    expect(firstFigureNumber(ctx, 'overhead-renders')).toBe(2)
    expect(firstFigureNumber(ctx, 'ea-figure-pages')).toBe(4)
    const pages = part('ea-figure-pages').build(ctx).blocks
    expect(pages.map((b) => (b.kind === 'figurePage' ? b.number : ''))).toEqual(['Figure 4', 'Figure 5'])
    // Parts the recipe does not list start at 1.
    expect(firstFigureNumber({ ...ctx, recipeParts: ['ea-figure-pages'] }, 'ea-figure-pages')).toBe(1)
  })

  it('number only the figures a file prints, while the draft numbers its placeholders too', () => {
    const names = ['Lakeshore', 'Ridge road']
    // No overview map and no renders came back; Ridge road has neither a before picture nor a simulation.
    const images: ReportImages = { ...allImages(names), overviewMap: null, overhead: [] }
    images.before = { Lakeshore: images.before!.Lakeshore }
    const file = context('referral-panoramas', names, { images, figures: [picture('Lakeshore')] })
    expect(firstFigureNumber(file, 'ea-figure-pages')).toBe(1)
    const pages = part('ea-figure-pages').build(file)
    expect(pages.blocks.map((b) => (b.kind === 'figurePage' ? `${b.number} ${b.title}` : ''))).toEqual([
      'Figure 1 Visualization from Lakeshore',
    ])
    // The page that is not printed is still named to complete.
    expect(pages.toComplete).toEqual(
      expect.arrayContaining([
        'Ridge road: picture before the project (field photograph or render)',
        'Ridge road: simulation (save the viewpoint)',
      ]),
    )
    // The draft keeps a numbered place for the overview map, the overhead render and the obliques, and both pages.
    const draft = { ...file, draft: true }
    expect(firstFigureNumber(draft, 'ea-figure-pages')).toBe(4)
    expect(part('ea-figure-pages').build(draft).blocks).toHaveLength(2)
  })

  describe('the figure page', () => {
    it('lays out the title, the project facts, both maps, before and after for each viewpoint', () => {
      const names = ['Lakeshore', 'Ridge road']
      const out = part('ea-figure-pages').build(context('referral-panoramas', names, { images: allImages(names) }))
      expect(out.toComplete).toEqual([])
      const page = out.blocks[1] as Extract<ReportBlock, { kind: 'figurePage' }>
      expect(page.title).toBe('Visualization from Ridge road')
      expect(page.facts.map((f) => [f.label, f.value])).toEqual([
        ['Project Number', 'A00000 CP 7'],
        ['Date', 'November 14, 2026'],
      ])
      expect(page.side.map((s) => [s.label, s.figure?.view])).toEqual([
        ['Location map and viewpoint', 'location Ridge road'],
        ['Regional map', 'regional'],
      ])
      expect(page.main.map((s) => [s.label, s.figure?.view])).toEqual([
        ['Before project', 'before Ridge road'],
        ['After project', 'Ridge road'],
      ])
      // The before picture says where it came from.
      expect(page.main[0].note).toMatch(/^Rendered before harvest/)
      const html = extraBlockHtml(page)
      expect(html).toContain('class="vf-page"')
      expect(html).toContain('<div class="vf-bar">Before project</div>')
      expect(html).toContain('Project Number: A00000 CP 7')
      expect(FIGURES_CSS).toMatch(/@page via-figure\{size:letter landscape/)
      expect(FIGURES_CSS).toContain('.vf-page{page:via-figure')
    })

    it('prints each page’s own figure-page maps: its location map and the regional map starring its viewpoint', () => {
      const names = ['Lakeshore', 'Ridge road']
      const images: ReportImages = {
        ...allImages(names),
        figurePageMaps: {
          location: { Lakeshore: picture('wedge Lakeshore'), 'Ridge road': picture('wedge Ridge road') },
          regional: picture('regional, both stars'),
          regionalFor: { Lakeshore: picture('regional Lakeshore'), 'Ridge road': picture('regional Ridge road') },
        },
      }
      const pages = part('ea-figure-pages').build(context('referral-panoramas', names, { images })).blocks
      expect(pages.map((page) => page.kind === 'figurePage' && page.side.map((s) => s.figure?.view))).toEqual([
        ['wedge Lakeshore', 'regional Lakeshore'],
        ['wedge Ridge road', 'regional Ridge road'],
      ])
      // Without a page's own, the one regional map.
      const shared = part('ea-figure-pages').build(
        context('referral-panoramas', names, {
          images: { ...images, figurePageMaps: { ...images.figurePageMaps!, regionalFor: undefined } },
        }),
      ).blocks
      expect(shared.map((page) => page.kind === 'figurePage' && page.side[1].figure?.view)).toEqual([
        'regional, both stars',
        'regional, both stars',
      ])
    })

    it('in the draft, prints a box saying what goes where for each missing picture; a file prints none; both list it', () => {
      const ctx = context('referral-panoramas', ['Lakeshore'], { office: {}, figures: [], draft: true })
      const out = part('ea-figure-pages').build(ctx)
      const listed = [
        'Project number (licence and cutting permit)',
        'Regional map',
        'Lakeshore: location map and viewpoint',
        'Lakeshore: picture before the project (field photograph or render)',
        'Lakeshore: simulation (save the viewpoint)',
      ]
      expect(out.toComplete).toEqual(listed)
      const html = extraBlockHtml(out.blocks[0])
      expect(html.match(/vf-pic vf-empty/g)).toHaveLength(4)
      expect(html).toContain('Regional map placing the project in its region')
      expect(html).toContain('Project Number: <span class="blank"></span>')
      expect(html).not.toContain('<img')
      // A file: the view has no picture before or after, so it has no page at all, only its list.
      const file = part('ea-figure-pages').build({ ...ctx, draft: false })
      expect(file.blocks).toEqual([])
      expect(file.toComplete).toEqual(listed)
      // With its simulation only, a file's page prints that picture and nothing for the rest; the blank project
      // number is a field to fill by hand and stays.
      const partial = part('ea-figure-pages').build({ ...ctx, draft: false, figures: [picture('Lakeshore')] })
      const page = partial.blocks[0] as Extract<ReportBlock, { kind: 'figurePage' }>
      expect(page.side).toEqual([])
      expect(page.main.map((s) => s.label)).toEqual(['After project'])
      const fileHtml = extraBlockHtml(page)
      expect(fileHtml).not.toContain('vf-pic vf-empty')
      expect(fileHtml).not.toContain('save the viewpoint')
      expect(fileHtml).toContain('Project Number: <span class="blank"></span>')
    })

    it('says so in the draft when no viewpoint was saved; a file prints nothing and lists it', () => {
      const out = part('ea-figure-pages').build(context('referral-panoramas', [], { draft: true }))
      expect(kinds(out.blocks)).toEqual(['text'])
      expect(out.toComplete).toEqual(['Figure pages: save a viewpoint'])
      const file = part('ea-figure-pages').build(context('referral-panoramas', []))
      expect(file.blocks).toEqual([])
      expect(file.toComplete).toEqual(['Figure pages: save a viewpoint'])
    })

    it('takes its wording from a parameter', () => {
      const own = figurePagesPart('my-figure-pages', {
        ...DEFAULT_FIGURE_WORDING,
        number: 'Plate {n}',
        page: { ...DEFAULT_FIGURE_WORDING.page, title: 'View from {viewpoint}' },
      })
      const page = own.build(context('referral-panoramas', ['Lakeshore'])).blocks[0]
      expect(page).toMatchObject({ number: 'Plate 1', title: 'View from Lakeshore' })
    })
  })

  describe('photograph / simulation pairs', () => {
    it('caption each picture under it, numbered when there are several, and label the before by its source', () => {
      const names = ['Lakeshore', 'Ridge road']
      const out = part('photo-simulation-pairs').build(
        context('form-2001-analysis-sheets', names, { images: allImages(names) }),
      )
      // A photograph that carried no date has it to complete; a render has none to give.
      expect(out.toComplete).toEqual(['Lakeshore: the date the photograph was taken'])
      expect(out.blocks.map((b) => (b.kind === 'figurePair' ? b.slots.map((s) => s.label) : []))).toEqual([
        ['Photograph 1: Lakeshore', 'Simulation 1: Lakeshore'],
        ['Before-harvest render 2: Ridge road', 'Simulation 2: Ridge road'],
      ])
      // Dated, as the references date theirs (01: "Photograph 1: VP1 – Mile High Resort (May 27, 2020)").
      const images = allImages(names)
      const dated = part('photo-simulation-pairs').build(
        context('form-2001-analysis-sheets', names, {
          images: {
            ...images,
            before: { ...images.before, Lakeshore: { ...images.before!.Lakeshore, takenOn: '2020-05-27' } },
          },
        }),
      )
      expect(dated.toComplete).toEqual([])
      expect(dated.blocks[0]).toMatchObject({ slots: [{ label: 'Photograph 1: Lakeshore (May 27, 2020)' }, {}] })
      // One viewpoint: no number.
      const one = part('photo-simulation-pairs').build(
        context('form-2001-analysis-sheets', ['Lakeshore'], { images: allImages(['Lakeshore']) }),
      ).blocks[0] as Extract<ReportBlock, { kind: 'figurePair' }>
      expect(one.slots[0].label).toBe('Photograph: Lakeshore')
      expect(extraBlockHtml(one)).toContain('<figcaption>Photograph: Lakeshore</figcaption>')
    })

    it('put a pair of panoramas on a landscape page from the shape the recipe says, or keep it on its own paper', () => {
      const names = ['Lakeshore']
      const images = allImages(names)
      const wide = { width: 900, height: 300 }
      const ctx = (recipeOptions: ReportContext['recipeOptions'] = {}) =>
        context('form-2001-analysis-sheets', names, {
          images: { ...images, before: { Lakeshore: { ...images.before!.Lakeshore, ...wide } } },
          figures: [{ ...picture('Lakeshore'), ...wide }],
          recipeOptions,
        })
      const pair = (recipeOptions?: ReportContext['recipeOptions']) =>
        part('photo-simulation-pairs').build(ctx(recipeOptions)).blocks[0] as Extract<
          ReportBlock,
          { kind: 'figurePair' }
        >
      // 3:1 is past the default 2.5:1.
      expect(pair().landscape).toBe(true)
      expect(pair({ widePairAspect: 4 }).landscape).toBeUndefined()
      // 06 and 07 keep them on legal portrait at the text width.
      expect(pair({ widePairs: 'report' }).landscape).toBeUndefined()
    })

    it('read a photograph’s date from its ISO day only, never a malformed one', () => {
      expect(photoDate('2020-06-25')).toBe('June 25, 2020')
      expect(photoDate('2020-06-25T18:04:00Z')).toBe('June 25, 2020')
      expect(photoDate('2020-02-30')).toBeNull()
      expect(photoDate('June 2020')).toBeNull()
      expect(photoDate(null)).toBeNull()
    })

    it('put the labels in the picture’s corner for the formats that do, under the view’s name', () => {
      const names = ['Lakeshore']
      const pair = part('photo-simulation-pairs').build(
        context('form-2001-analysed-photos', names, { images: allImages(names) }),
      ).blocks[0] as Extract<ReportBlock, { kind: 'figurePair' }>
      expect(pair).toMatchObject({ placement: 'inset', title: 'Lakeshore' })
      expect(pair.slots.map((s) => s.label)).toEqual(['Existing Condition', 'Proposed Development'])
      const html = extraBlockHtml(pair)
      expect(html).toContain('<span class="vf-inset">Existing Condition</span>')
      expect(html).not.toContain('<figcaption>')
      expect(figureWording('appendix-1-net-rock').pair.before.photo).toBe('Photo')
      expect(figureWording('unknown').pair).toEqual(DEFAULT_FIGURE_WORDING.pair)
    })

    it('print placeholders in the draft, nothing in a file, and list both pictures when missing', () => {
      const ctx = context('appendix-1-net-private-rock', ['Lakeshore'], { figures: [], draft: true })
      const out = part('photo-simulation-pairs').build(ctx)
      const listed = [
        'Lakeshore: field photograph or render before harvest',
        'Lakeshore: simulation (save the viewpoint)',
      ]
      expect(out.toComplete).toEqual(listed)
      expect(extraBlockHtml(out.blocks[0]).match(/vf-pic vf-empty/g)).toHaveLength(2)
      const file = part('photo-simulation-pairs').build({ ...ctx, draft: false })
      expect(file.blocks).toEqual([])
      expect(file.toComplete).toEqual(listed)
    })

    it('in a file, print the one picture a pair has, its numbered caption saying which', () => {
      const names = ['Lakeshore', 'Ridge road']
      const images = allImages(names)
      // Lakeshore has its photograph but no simulation; Ridge road has both.
      const ctx = context('form-2001-analysis-sheets', names, {
        images,
        figures: [picture('Ridge road')],
        recipeParts: ['photo-simulation-pairs'],
        recipeOptions: { numberedPairs: true },
      })
      const out = part('photo-simulation-pairs').build(ctx)
      const pairs = out.blocks as Array<Extract<ReportBlock, { kind: 'figurePair' }>>
      expect(pairs.map((pair) => pair.slots.map((s) => s.label))).toEqual([
        ['Photograph 1: Lakeshore'],
        ['Before-harvest render 2: Ridge road', 'Simulation 2: Ridge road'],
      ])
      expect(pairs.map((pair) => pair.caption)).toEqual([
        'Figure 1. View from Lakeshore before harvest.',
        'Figure 2. View from Ridge road before harvest (rendered from the terrain model), and the simulated view after harvest.',
      ])
      expect(out.toComplete).toContain('Lakeshore: simulation (save the viewpoint)')
    })
  })

  describe('map pages', () => {
    it('caption the overview map by format and viewpoint count, with its legend, scale and north arrow', () => {
      const names = ['Lakeshore', 'Ridge road']
      const map = part('overview-map').build(context('referral-panoramas', names, { images: allImages(names) }))
      expect(map.toComplete).toEqual([])
      const block = map.blocks[0] as Extract<ReportBlock, { kind: 'mapFigure' }>
      expect(block.caption).toBe('Figure 1: Observer viewpoint locations')
      const html = extraBlockHtml(block)
      expect(html).toContain('class="vf-north"')
      expect(html).toContain('Proposed block')
      expect(html).toContain('1:50,000')
      expect(
        (
          part('overview-map').build(context('referral-panoramas', ['Lakeshore'], { images: allImages(['Lakeshore']) }))
            .blocks[0] as { caption: string }
        ).caption,
      ).toBe('Figure 1: Observer viewpoint location')
      expect(
        (
          part('overview-map').build(context('perspective-report-gross', names, { images: allImages(names) }))
            .blocks[0] as { caption: string }
        ).caption,
      ).toBe('Appendix A1: Viewpoint map')
    })

    it('add nothing over a map that prints its own legend, scale and north arrow', () => {
      const images = allImages(['Lakeshore'])
      images.overviewMap = { ...images.overviewMap!, map: { ...images.overviewMap!.map, inPicture: true } }
      const html = extraBlockHtml(
        part('overview-map').build(context('referral-panoramas', ['Lakeshore'], { images })).blocks[0],
      )
      expect(html).not.toContain('vf-north')
      expect(html).not.toContain('vf-key')
    })

    it('print a placeholder overview map in the draft, nothing in a file, and list it when missing', () => {
      const out = part('overview-map').build(context('referral-panoramas', ['Lakeshore'], { draft: true }))
      expect(out.toComplete).toEqual(['Overview map'])
      expect(extraBlockHtml(out.blocks[0])).toContain('vf-pic vf-empty')
      const file = part('overview-map').build(context('referral-panoramas', ['Lakeshore']))
      expect(file).toEqual({ blocks: [], toComplete: ['Overview map'] })
    })

    it('list a part a composed map could not draw, which the map leaves empty', () => {
      const images = allImages(['Lakeshore'])
      const sheet = { ...picture('sheet'), map: { inPicture: true, missing: ['key map'] } }
      const out = part('overview-sheet').build(
        context('perspective-report-gross', ['Lakeshore'], {
          images: { ...images, overviewSheet: sheet },
          recipeParts: ['overview-sheet'],
        }),
      )
      expect(kinds(out.blocks)).toEqual(['figure'])
      expect(out.toComplete).toEqual(['Overview sheet: key map'])
    })

    it('lay out each overhead render, then the obliques side by side under one caption naming the blocks', () => {
      const names = ['Lakeshore']
      const out = part('overhead-renders').build(
        context('form-2001-analysis-sheets', names, { images: allImages(names) }),
      )
      expect(out.toComplete).toEqual([])
      // The renders start a page, the overhead drawn compact so its obliques share the page (01 p7).
      expect(kinds(out.blocks)).toEqual(['pageBreak', 'mapFigure', 'figureGrid'])
      expect(out.blocks[1]).toMatchObject({ caption: 'Figure 2: Overhead render, model confirmation', compact: true })
      expect(extraBlockHtml(out.blocks[1])).toContain('vf-map vf-compact')
      expect(out.blocks[2]).toMatchObject({
        columns: 2,
        caption: 'Figure 3: Oblique renders, model confirmation - Blocks X1 and X2',
      })
      expect(extraBlockHtml(out.blocks[2])).toContain('vf-cols-2')
    })

    it('print an overhead and an oblique placeholder in the draft when no render was given, nothing in a file', () => {
      const out = part('overhead-renders').build(context('form-2001-analysis-sheets', ['Lakeshore'], { draft: true }))
      expect(kinds(out.blocks)).toEqual(['pageBreak', 'mapFigure', 'figureGrid'])
      const listed = ['Overhead render of the blocks', 'Oblique renders of the blocks']
      expect(out.toComplete).toEqual(listed)
      const file = part('overhead-renders').build(context('form-2001-analysis-sheets', ['Lakeshore']))
      expect(file).toEqual({ blocks: [], toComplete: listed })
      expect(andList(['A', 'B', 'C'])).toBe('A, B and C')
    })
  })

  it('print through the report: no template braces, Markdown names every picture place', () => {
    const names = ['Lakeshore']
    const ctx = context('referral-panoramas', names, { images: allImages(names) })
    const blocks = FIGURE_PARTS.flatMap((p) => p.build(ctx).blocks)
    const html = reportHtml(report(blocks), null)
    expect(html).not.toMatch(/\{\w+\}|undefined|NaN/)
    expect(html).toContain('@page via-figure')
    const md = reportMarkdown(report(blocks))
    expect(md).toContain('**Figure 4: Visualization from Lakeshore**')
    expect(md).toContain('- Regional map: _regional_')
    const draft = FIGURE_PARTS.flatMap(
      (p) => p.build(context('referral-panoramas', names, { figures: [], draft: true })).blocks,
    )
    expect(reportMarkdown(report(draft))).toContain('- Before project: to come, Lakeshore: a field photograph')
    // A file names no missing picture where it would print: only its to-complete list does.
    const file = FIGURE_PARTS.flatMap((p) => p.build(context('referral-panoramas', names, { figures: [] })).blocks)
    expect(reportMarkdown(report(file))).not.toContain('to come')
    expect(reportHtml(report(file), null)).not.toMatch(/vf-pic vf-empty|class="placeholder"|save the viewpoint/)
  })
})

describe('block marks on the plain simulation', () => {
  const marked = (name: string): ReportFigure => ({
    ...picture(`after ${name}`),
    marks: [
      { x: 0.5, y: 0.6, label: 'Block X1', status: 'visible' },
      { x: 0.2, y: 0.4, label: 'Block X2', status: 'possible glimpses' },
    ],
  })
  const names = ['Hwy 31']
  const ctx = context('referral-panoramas', names, {
    images: { ...allImages(names), after: { 'Hwy 31': marked('Hwy 31') } },
  })

  it('26: an arrow and name to the block in view and a ring round the glimpsed one, never an outline', () => {
    // 26's Figure 2 names its visible disturbance; Figure 3 rings the one hidden. The memo counts X1 in view, so the
    // figure must mark it.
    const html = part('ea-figure-pages').build(ctx).blocks.map(extraBlockHtml).join('')
    expect(html).toContain('<svg class="vf-marks" viewBox="0 0 300 200"')
    expect(html).toContain('>Block X1<')
    expect(html).toContain('Block X2 (glimpses only)')
    expect(html.match(/<circle /g)?.length).toBe(2) // X2's ring: a white halo under the red dashes
    expect(html).toMatch(/<path d="M[^"]+ Z" fill="#fff"/) // X1's arrowhead
    expect(html).not.toContain('<polygon')
  })

  it('05/06 pairs: an arrow and label to every block', () => {
    const html = part('photo-simulation-pairs').build(ctx).blocks.map(extraBlockHtml).join('')
    expect(html).toContain('>Block X1<')
    expect(html).toContain('Block X2 (glimpses only)')
  })
})

describe('the 11 x 17 overview sheet', () => {
  const names = ['Lakeshore']
  const sheet: ReportFigure = {
    ...picture('sheet'),
    width: 3300,
    height: 2130,
    map: { scale: '1:15,000', inPicture: true },
  }

  it('prints full-size on a sheet page of its own, its scale named, and falls back to the overview map', () => {
    const ctx = context('perspective-report-gross', names, { images: { ...allImages(names), overviewSheet: sheet } })
    const [block] = part('overview-sheet').build(ctx).blocks
    expect(block).toMatchObject({ kind: 'figure', figure: sheet })
    expect((block as { caption: string }).caption).toContain('(1:15,000 at 11 × 17)')
    const html = reportHtml(report([block]), null)
    expect(html).toMatch(/<figure class="sheet full"( id="f\d+")?>/)
    expect(html).toContain('@page sheetfull{size:17in 11in;margin:0')
    const without = part('overview-sheet').build(
      context('perspective-report-gross', names, { images: allImages(names) }),
    )
    expect(without.blocks[0].kind).toBe('mapFigure')
  })
})

describe('simulation pages (02)', () => {
  it('print each simulation on a landscape page with the accuracy disclaimer, then the obliques together', () => {
    const names = ['Lakeshore']
    const sheet = { ...picture('Lakeshore', 'Lakeshore: simulation'), width: 1224, height: 498 }
    const ctx = context('district-summary', names, {
      images: allImages(names),
      figures: [sheet],
      recipeParts: ['simulation-pages'],
    })
    const out = part('simulation-pages').build(ctx)
    expect(kinds(out.blocks)).toEqual(['figurePair', 'figureGrid'])
    expect(out.blocks[0]).toMatchObject({ landscape: true })
    const pair = out.blocks[0]
    expect(pair.kind === 'figurePair' && pair.slots[0]).toMatchObject({
      label: 'Figure 1: Lakeshore – Simulated cutblocks',
      figure: sheet,
      note: SIMULATION_DISCLAIMER,
    })
    expect(out.blocks[1]).toMatchObject({ landscape: true, caption: 'Figure 2: Oblique renders, model confirmation' })
    expect(SIMULATION_DISCLAIMER).toContain('not a field-verified photograph')
    const html = extraBlockHtml(out.blocks[0])
    expect(html).toContain('class="vf-pair vf-landscape"')
    expect(html).toContain('not a field-verified photograph')
    expect(FIGURES_CSS).toContain('.vf-landscape{page:via-figure')
    expect(extraBlockHtml(out.blocks[1])).toContain('vf-grid vf-landscape')
    // Without a saved view: a placeholder, listed.
    const empty = part('simulation-pages').build(
      context('district-summary', names, { recipeParts: ['simulation-pages'], figures: [] }),
    )
    expect(empty.toComplete).toEqual(['Lakeshore: simulation (save the viewpoint)'])
  })
})

describe('panorama figure pages (26)', () => {
  const names = ['Hwy 31']
  const tall = (view: string): ReportFigure => ({
    ...picture(view),
    width: 2400,
    height: 2769,
    landformRows: { y: 1500, height: 200 },
    marks: [{ x: 0.2, y: 0.58, label: 'Block 2', status: 'possible glimpses' }],
  })
  const images = { ...allImages(names), after: { 'Hwy 31': tall('after') } }

  it('shows a wide band round the landform when the recipe asks, the marks in the same band', () => {
    const ctx = context('referral-panoramas', names, { images, recipeOptions: { figurePanorama: 2.4 } })
    const html = part('ea-figure-pages').build(ctx).blocks.map(extraBlockHtml).join('')
    // 2400 / 1000 rows: the box is 2.4:1, the band 1100-2100 of 2769.
    expect(html).toContain('class="vf-pic vf-fit vf-pano" style="--ar:2.4000"')
    expect(html).toContain('object-fit:cover;object-position:50% 62.18%')
    // The slot round it takes the band's shape too, so the box is as wide as the column allows.
    expect(html).toContain('<div class="vf-slot vf-sized" style="--ar:2.4000"><div class="vf-bar">After project')
    expect(html).toContain('viewBox="0 1100 2400 1000"')
  })

  it('keeps a tall landform’s pictures 2.4:1, the before in the after’s band so no marked block is cut (26, VP1)', () => {
    const vp1 = (view: string, marks: ReportFigure['marks']): ReportFigure => ({
      ...picture(view),
      width: 2400,
      height: 2867,
      landformRows: { y: 513, height: 1593 },
      ...(marks ? { marks } : {}),
    })
    const marks = [
      { x: 0.965, y: 0.583, label: 'Block 2', status: 'visible' },
      { x: 0.408, y: 0.598, label: 'Block 20', status: 'not visible' },
      { x: 0.434, y: 0.482, label: 'Block 22', status: 'not visible' },
    ]
    const ctx = context('referral-panoramas', names, {
      images: {
        ...allImages(names),
        before: { 'Hwy 31': { ...vp1('before', undefined), source: 'render' } },
        after: { 'Hwy 31': vp1('after', marks) },
      },
      recipeOptions: { figurePanorama: 2.4 },
    })
    const html = part('ea-figure-pages').build(ctx).blocks.map(extraBlockHtml).join('')
    // Both pictures 2.4:1 (rows 810-1810 of 2867), not the landform's 1.3:1.
    expect(html.match(/class="vf-pic vf-fit vf-pano" style="--ar:2\.4000"/g)).toHaveLength(2)
    expect(html.match(/object-position:50% 43\.39%/g)).toHaveLength(2)
    expect(html).toContain('viewBox="0 810 2400 1000"')
  })

  it('shows the whole picture without the option', () => {
    const html = part('ea-figure-pages')
      .build(context('referral-panoramas', names, { images }))
      .blocks.map(extraBlockHtml)
      .join('')
    expect(html).not.toContain('vf-pano')
  })
})

describe('the portrait end map page', () => {
  it('is never taken over by the landscape analysis-sheet page rule', () => {
    const map: ReportFigure = {
      ...picture('end map'),
      width: 2135,
      height: 3300,
      map: { scale: '1:25,000', inPicture: true },
    }
    const html = reportHtml(report([{ kind: 'figure', figure: map, caption: 'VIA overview map' }]), null)
    expect(html).toMatch(/<figure class="sheet portrait"( id="f\d+")?>/)
    // Equal specificity: the landscape rule must exclude portrait sheets, or it wins by coming later.
    expect(html).toContain('figure.sheet:not(.full):not(.portrait){page:sheet')
  })
})

describe('figure pages in a report with an Images contents list', () => {
  it('anchor the page on its own tag, never as a child that would take a grid cell', () => {
    const names = ['Lakeshore']
    const ctx = context('referral-panoramas', names, { images: allImages(names) })
    const blocks = part('ea-figure-pages').build(ctx).blocks
    const html = reportHtml({ ...report(blocks), layout: { paper: 'letter', cover: false, contents: true } }, null)
    expect(html).toMatch(/<section class="vf-page" id="f\d+"><div class="vf-side">/)
    expect(html).not.toMatch(/<section class="vf-page"><a id=/)
  })
})
