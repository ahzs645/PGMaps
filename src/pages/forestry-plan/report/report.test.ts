import { samplePlan } from '../../block-planning/plan'
import { describe, expect, it, vi } from 'vitest'
import { settledValue, testRegistry } from '@/lib/state/testing'
import { shapeSignature } from '@/lib/geo/shapeSignature'
import { addBlock, addSale, setEntry, updateSale } from '../../block-planning/edits'
import { hazardForm } from '@/lib/forestry/fireHazard/form'
import type { Given } from '../answers'
import { FACTS_VERSION, type BlockFacts } from '../auto/facts'
import { compareSchedules } from '../compare'
import type { Topic, Verdict } from '../rulings'
import { practicePlan } from '../scenarios'
import { impactRevision, roadRevision, selection, type Note } from '../selection'
import { overviewSvg } from './overview'
import { planningDocument, reportFacts, type ReportOptions } from './report'
import { planningReportAtom } from './state/web'

const projectName = 'Bouchie Creek comparison'
const plan = await practicePlan('quesnel')
const block = plan.blocks[0]
const smaller = plan.schedules.find((s) => s.name === 'Smaller cut')!
const deferred = plan.schedules.find((s) => s.name === 'Deferred 10 years')!
const date = '2026-12-21'
const pick = selection(plan, block.id, deferred.id)!.pick
const road = {
  name: 'Sketch',
  project: 'Access',
  geometry: {
    type: 'LineString' as const,
    coordinates: [
      [-122.642, 53.006],
      [-122.639, 53.007],
    ],
  },
}
const rows: Note[] = [
  { pick, tool: 'road-design', summary: 'Road 1 · 215 m', date, road },
  { pick, tool: 'visual-quality', summary: 'Saved viewpoint', date, routeRevision: roadRevision(road) },
  { pick, tool: 'impact', summary: 'Patch test', date, landscape: impactRevision(plan, deferred.id) },
  { pick: selection(plan, block.id, smaller.id)!.pick, tool: 'eca', summary: 'Reduced cut · 2026 ECA', date },
]

describe('consolidated planning report', () => {
  it('draws the neighbouring disturbances, preserving distant records outside the diagram', () => {
    const sample = samplePlan()
    const fact = reportFacts({ projectName, plan: sample, rows: [] })
    const svg = overviewSvg(fact, sample.reviewSchedule)!
    expect(svg.split('clip-path="url(#extent)"')[1].split('</g>')[0]).toContain('<path')
    const distant = { ...sample.baseline[0], id: 'south', geometry: block.shapes[0].geometry }
    const expanded = { ...sample, baseline: [...sample.baseline, distant] }
    const withDistant = reportFacts({ projectName, plan: expanded, rows: [] })
    expect(withDistant.surroundings).toHaveLength(3)
    expect(overviewSvg(withDistant, sample.reviewSchedule)).toBe(svg)
  })

  it('compares all schedules without counting an uncut block or mixing alternatives', () => {
    const facts = reportFacts({ projectName, plan, rows })
    expect(facts.review.cuts).toBe(plan.blocks.length)
    expect(facts.schedules[0]).toMatchObject({ area: 0, cuts: 0, years: '—', saved: 0 })
    const small = facts.schedules.find((s) => s.id === smaller.id)!
    const cut = (id: string) => selection(plan, id, smaller.id)!.hectares
    expect(small.area).toBeCloseTo(
      plan.blocks.reduce((sum, b) => sum + cut(b.id), 0),
      2,
    )
    expect(small.area).toBeLessThan(facts.review.area)
    expect(small).toMatchObject({ years: '2027–2029', saved: 1 })
    expect(facts.schedules.find((s) => s.id === deferred.id)).toMatchObject({ years: '2037–2039', saved: 3 })
    const report = planningDocument(facts, { details: true }, date)
    expect(report.metadata?.title).toBe(projectName)
    expect(JSON.stringify(report)).toContain('Reduced cut · 2026 ECA')
    const bare = reportFacts({ projectName, plan: { ...plan, baseline: [] }, rows: [] })
    expect(JSON.stringify(planningDocument(bare, { details: true }, date))).toContain('No past disturbances')
  })
  it('prints a settled answer in one line, and only the results of the schedule under review', () => {
    const given = (topic: Topic, verdict: Verdict, extra = {}) =>
      ({ topic, verdict, words: `Words on ${topic}.`, from: 'worked out', ...extra }) as unknown as Given
    const ruling = { topic: 'size', verdict: 'meets', words: 'Checked by hand.', date } as unknown as Given['ruling']
    const answers = new Map([
      [
        block.id,
        [
          given('land', 'meets'),
          given('protected', 'none'),
          given('views', 'settle'),
          given('size', 'meets', { ruling }),
        ],
      ],
    ])
    const facts = reportFacts({ projectName, plan, rows, answers })
    const text = (details: ReportOptions['details']) =>
      JSON.stringify(planningDocument(facts, { answers: true, details }, date))
    expect(text('review')).not.toContain('Words on land')
    expect(text('review')).toContain('Words on views')
    expect(text('review')).toContain('Checked by hand')
    expect(text(true)).toContain('Words on land')
    expect(text('review')).not.toContain('Reduced cut · 2026 ECA')
    expect(text('review').length).toBeLessThan(text(true).length)
  })
  it('puts volume, clearing and rules beside each schedule', () => {
    const compared = compareSchedules({
      plan,
      rows,
      facts: [],
      blockIds: plan.blocks.map((b) => b.id),
      answers: () => new Map(),
      recovery: 40,
    })
    const text = JSON.stringify(
      planningDocument(reportFacts({ projectName, plan, rows, compared }), { details: false }, date),
    )
    expect(text).toContain('Volume m³')
    // Nothing was read for these blocks, and the table says so.
    expect(text).toContain('Not read')
    expect(text).toContain('Not checked')
  })
  it('prints the fire hazard form with blanks for what is scored on site', () => {
    const hazard = hazardForm({ community: 400, slope: 36 }, 41)
    const answers = new Map([
      [block.id, [{ topic: 'hazard', verdict: 'settle', words: '', hazard } as unknown as Given]],
    ])
    const facts = reportFacts({ projectName, plan, rows, answers })
    const text = (on: boolean) => JSON.stringify(planningDocument(facts, { hazard: on, details: false }, date))
    expect(text(true)).toContain('Fire hazard form')
    expect(text(true)).toMatch(/____ \(\d+ to \d+\)/)
    expect(text(false)).not.toContain('Fire hazard form')
  })
  it('sets out the timber sales and what is offered each fiscal year, unless they are turned off', () => {
    expect(
      JSON.stringify(planningDocument(reportFacts({ projectName, plan, rows }), { details: false }, date)),
    ).not.toContain('Timber sales')
    const made = addSale(plan, [block.id], 'A98765')
    const offered = updateSale(made.plan, made.id, { offer: { fiscal: 2028, quarter: 'Q2' } })
    const facts = reportFacts({ projectName, plan: offered, rows, offerTarget: 50_000 })
    const text = JSON.stringify(planningDocument(facts, { details: false }, date))
    for (const part of ['A98765', 'Q2 2027/28', 'no volume yet', 'not a cruise']) expect(text).toContain(part)
    expect(JSON.stringify(planningDocument(facts, { details: false, sales: false }, date))).not.toContain('A98765')
  })
  it('sets out the way in, the haul and what to arrange, unless that part is turned off', () => {
    const { geometry } = selection(plan, block.id, plan.reviewSchedule)!.shape
    const road = { name: 'Beaver FSR', kind: 'fsr', surface: 'loose', metres: 400, from: [0, 0], at: [0, 0] }
    const mill = { id: 'm', company: 'Sawmill Ltd.', town: 'Quesnel', km: 31, pavedKm: 12, heading: 'east', via: [] }
    const access = { road, mills: [mill], roads: [] }
    const facts = [
      { version: FACTS_VERSION, blockId: block.id, footprint: shapeSignature(geometry), missing: [], access },
    ]
    const report = reportFacts({ projectName, plan, rows: [], facts: facts as unknown as BlockFacts[] })
    const text = JSON.stringify(planningDocument(report, { details: false }, date))
    expect(text).toContain('400 m from Beaver FSR')
    expect(text).toContain('Sawmill Ltd., Quesnel')
    expect(text).toContain('Authority to build the new road')
    expect(JSON.stringify(planningDocument(report, { details: false, roads: false }, date))).not.toContain(
      'Roads and haul',
    )
  })

  it('hides an old route, visual, and impact after changes and keeps the matching alternative', () => {
    const edited = setEntry(plan, plan.reviewSchedule, block.id, { year: 2028 })
    const updated = reportFacts({ projectName, plan: edited, rows })
    expect(updated).toMatchObject({ omitted: 3, retained: 1 })
    const text = JSON.stringify(planningDocument(updated, { details: true }, date))
    expect(text).not.toContain('215 m')
    expect(text).not.toContain('Saved viewpoint')
    expect(text).not.toContain('Patch test')
    expect(text).toContain('Reduced cut')
    const neighbour = addBlock(plan, 'Upper slope', block.shapes[0].geometry).plan
    const changed = reportFacts({ projectName, plan: neighbour, rows })
    expect(changed).toMatchObject({ omitted: 1, retained: 3 })
    expect(changed.review.area).toBeCloseTo(
      updated.review.area + selection(plan, block.id, plan.reviewSchedule)!.hectares,
    )
    expect(JSON.stringify(planningDocument(changed, { details: false }, date))).not.toContain('215 m')
  })
  it('renders a saved road only with its matching cuts and preserves interior rings', () => {
    const facts = reportFacts({ projectName, plan, rows })
    expect(overviewSvg(facts, deferred.id)).toContain('stroke-dasharray')
    expect(overviewSvg(facts, plan.reviewSchedule)).not.toContain('stroke-dasharray')
    expect(overviewSvg(facts, plan.schedules[0].id)).toBeUndefined()
    const trial = samplePlan()
    const shape = trial.blocks[0].shapes[0].geometry
    if (shape.type !== 'Polygon') throw Error('Expected a polygon')
    shape.coordinates.push([
      [-122.767, 53.991],
      [-122.767, 53.992],
      [-122.766, 53.992],
      [-122.767, 53.991],
    ])
    const svg = overviewSvg(reportFacts({ projectName, plan: trial, rows: [] }), trial.reviewSchedule)!
    expect(svg).toContain('ZM')
    expect(svg).toContain('fill-rule="evenodd"')
    expect(svg).not.toMatch(/NaN|Infinity/)
  })
  it('draws the streams and roads that were read round a cut, and says when they were not', () => {
    const [x, y] = block.shapes[0].geometry.coordinates.flat(3).slice(0, 2) as number[]
    const across = (d: number) => [
      [x - 0.01, y + d],
      [x + 0.01, y + d],
    ]
    const facts = [
      {
        version: FACTS_VERSION,
        blockId: block.id,
        footprint: shapeSignature(selection(plan, block.id, plan.reviewSchedule)!.shape.geometry),
        water: { lines: [across(0.001)], bodies: [] },
        access: { mills: [], roads: [{ kind: 'resource', line: across(0.002) }] },
      },
    ] as unknown as BlockFacts[]
    const options = { details: false, mapSchedule: plan.reviewSchedule } as ReportOptions
    const image = { bytes: new Uint8Array(), format: 'png' as const, width: 1, height: 1 }
    const said = (read: BlockFacts[]) => {
      const report = reportFacts({ projectName, plan, rows: [], facts: read })
      return {
        svg: overviewSvg(report, plan.reviewSchedule)!,
        text: JSON.stringify(planningDocument(report, options, date, image)),
      }
    }
    const drawn = said(facts)
    expect(drawn.svg).toContain('Streams, rivers, wetlands and lakes')
    expect(drawn.svg).toContain('>Mapped roads<')
    const none = said([])
    expect(none.svg).not.toContain('Mapped')
    expect(none.text).toContain('Mapped roads not read for these blocks')
    expect(none.text).toContain('Streams, wetlands and lakes not read for these blocks')
  })
  it('excludes a visual result tied to a different road without losing the block impact or date', () => {
    const withoutRoad = rows.filter((note) => note.tool !== 'road-design')
    const facts = reportFacts({ projectName, plan, rows: withoutRoad })
    const text = JSON.stringify(planningDocument(facts, { details: true }, date))
    expect(facts).toMatchObject({ omitted: 1, retained: 2 })
    expect(text).not.toContain('Saved viewpoint')
    expect(text).toContain('Patch test')
    expect(text).toContain('Saved ' + date)
    expect(text).toContain('1 earlier result excluded')
    expect(text).toContain('No saved result')
    expect(text).toContain('Visual quality')
  })
  it('includes local acquisition scope even for zero results and names overlapping reporting issues', () => {
    const area = {
      ...plan.area,
      nearbyRead: {
        label: 'Local screen',
        sources: 'both' as const,
        readOn: date,
        fromYear: 1980,
        throughYear: 2026,
        marginMetres: 2000,
        added: 0,
        duplicates: 0,
        omitted: 0,
      },
    }
    const history = reportFacts({ projectName, plan: { ...plan, area }, rows: [] }).history.join(' ')
    expect(history).toContain('2 km')
    expect(history).toContain('1980')
    expect(history).toContain(date)
    const trial = samplePlan()
    trial.area.unit = {
      source: 'Order units, Other district (DataBC legal planning objectives, 1 polygons), read 2026-12-20',
      geometry: trial.blocks[0].shapes[0].geometry,
    }
    expect(reportFacts({ projectName, plan: trial, rows: [] }).history.join(' ')).toContain('Boundary mismatch')
  })
  it('uses the date at build time, previews the exact Word file and retains it when PDF fails', async () => {
    const writer = await import('@/branding/kitDocumentFiles')
    const layout = await import('@/branding/wordLayout')
    const bytes = new Uint8Array([80, 75])
    const write = vi.spyOn(writer, 'kitDocumentDocx').mockResolvedValue(bytes)
    const pdf = vi.spyOn(layout, 'wordPdf').mockRejectedValue(Error('Unavailable font'))
    const registry = testRegistry({ now: new Date(2026, 11, 21, 12) })
    const request = { projectName, plan, rows, brand: null, options: { details: true, title: 'Comparison' } }
    try {
      registry.set(planningReportAtom, request)
      const result = await settledValue(registry, planningReportAtom)
      expect(write).toHaveBeenCalledWith(
        expect.objectContaining({ metadata: expect.objectContaining({ title: 'Comparison' }) }),
        date,
      )
      expect(pdf).toHaveBeenCalledWith(bytes)
      expect(result.pdf).toBeUndefined()
      expect(result.notes).toContain('Unavailable font')
      expect(result.word.size).toBe(2)
      expect(result.stem).toBe('Comparison-planning-report')
    } finally {
      write.mockRestore()
      pdf.mockRestore()
      registry.dispose()
    }
  })
})

it('charts the effective areas of alternatives separately, retaining deferred and zero values', async () => {
  const { scheduleFigure } = await import('./scheduleFigure')
  const { figureArtwork } = await import('@/lib/reportFigure')
  for (const location of ['quesnel', 'princeGeorge'] as const) {
    const input = await practicePlan(location)
    const facts = reportFacts({ projectName, plan: input, rows: [] })
    const chart = scheduleFigure(facts)
    expect(chart.series[0].points).toEqual(facts.schedules.map((s, i) => [i, s.area]))
    expect(chart.options.stacked).toBeUndefined()
    const art = figureArtwork(chart)
    expect(art.svg).toContain('Gross hectares')
    const doc = planningDocument(facts, { details: false, comparison: true }, date, undefined, {
      ...art,
      bytes: new Uint8Array([1]),
      format: 'png',
    })
    expect(JSON.stringify(doc)).toContain('Gross hectares of effective cuts per alternative')
  }
})
