import { describe, expect, it } from 'vitest'
import { assess } from '../../../packages/legal-rules/engine/evaluate'
import { releaseKey, type Pack } from '../../../packages/legal-rules/src/contract'
import { defaults } from '@/lib/legal/library'
import { setFact } from '@/lib/legal/review/caseEdits'
import { caseInputs } from '@/lib/legal/review/measurements'
import { questions } from '@/lib/legal/review/questions'
import { newReviewCase } from '@/lib/legal/review/scopes'
import type { ReviewCase } from '@/lib/legal/review/reviewCase'
import {
  objectiveOffer,
  VIA_MEASURES,
  VIA_PERSPECTIVE_OPERATION,
  VQO_CHOICE,
  VIEW_INSTRUMENTS,
  viaMeasurements,
  viewCase,
} from './legalCheck'
import { runFigures, type RunFigureSource } from './runFigures'
import { parseViaReview } from './via'
import {
  DEFAULT_VISUAL_QUALITY_THRESHOLDS,
  assessObjective,
  VISUAL_QUALITY_CLASSES,
  type VisualQualityClassId,
} from './vqo'

const DATE = '2026-11-17'
const breakdown = (cumulative: number) => ({
  existingPercent: cumulative / 2,
  disturbancePercent: 0,
  proposedPercent: cumulative / 2,
  cumulativePercent: cumulative,
})
const ready = (cumulative: number): RunFigureSource => ({
  perspectiveAlteration: breakdown(cumulative),
  planimetricAlteration: breakdown(cumulative),
  perspectiveByStation: [breakdown(cumulative)],
  assessmentStationIndex: 0,
  quality: { numericalReady: true, warnings: [], gaps: [] },
})
const provisional = (cumulative: number): RunFigureSource => ({
  ...ready(cumulative),
  quality: { numericalReady: false, warnings: [], gaps: [{ id: 'no-canopy', text: 'Canopy not read.' } as never] },
})

const packsOf = (review: ReviewCase) =>
  defaults.filter((p) => VIEW_INSTRUMENTS.includes(p.id) && review.selected.includes(releaseKey(p)))

/** The case's releases evaluated as the page's review evaluates them. */
function evaluate(review: ReviewCase, source: RunFigureSource | null, stale = false) {
  const packs = packsOf(review)
  const measurements = viaMeasurements(runFigures(source, { stale }), 'Test viewpoint')
  const inputs = caseInputs(packs, review, measurements, { measures: VIA_MEASURES })
  return { packs, report: assess(review.date, packs, inputs) }
}
const answered = (objective: VisualQualityClassId, order = 'Prince George District order (2005)') => {
  let review = newReviewCase('view', DATE, defaults)
  const pack = packsOf(review)[0]
  review = setFact(review, pack, 'vqo', VQO_CHOICE[objective])
  return setFact(review, pack, 'vqo-order', order)
}
const status = (review: ReviewCase, source: RunFigureSource | null, rule: string, stale = false) =>
  evaluate(review, source, stale).report.releases[0].findings.find((f) => f.rule === rule)?.status

describe('the visual quality page’s legal check', () => {
  it('reviews the view scope’s release, which binds the perspective fact to the page’s run', () => {
    const review = newReviewCase('view', DATE, defaults)
    expect(review.selected).toEqual(['bc.omineca.visual-quality@1.2.0'])
    const pack = packsOf(review)[0]
    expect(pack.spatialBindings).toEqual([
      { fact: 'perspective', operation: VIA_PERSPECTIVE_OPERATION, output: 'cumulative-percent' },
    ])
  })

  it('hands over the figure only from a ready run, and withholds it with the run’s first gap otherwise', () => {
    expect(viaMeasurements(runFigures(ready(9.5)), 'Hill')[0]).toMatchObject({ value: 9.5 })
    expect(viaMeasurements(runFigures(ready(9.5)), 'Hill')[0].evidence).toContain('Hill')
    for (const [figures, words] of [
      [runFigures(null), 'Not run'],
      [runFigures(null, { stale: true }), 'Out of date'],
      [runFigures(provisional(9.5)), 'Canopy not read'],
    ] as const) {
      const [m] = viaMeasurements(figures, null)
      expect(m.value).toBeNull()
      expect(m.evidence).toContain(words)
    }
  })

  it('a ready figure above the objective’s range raises the rule; at or below it, it does not', () => {
    const review = answered('partial-retention')
    expect(status(review, ready(9.5), 'over-partial-retention')).toBe('review_required')
    expect(status(review, ready(7), 'over-partial-retention')).toBe('condition_not_triggered')
    expect(status(review, ready(3), 'over-partial-retention')).toBe('condition_not_triggered')
  })

  it('a withheld figure leaves the rule open, never settled, and the reviewer is not asked to type it', () => {
    const review = answered('partial-retention')
    for (const source of [null, provisional(30)]) {
      expect(status(review, source, 'over-partial-retention')).toBe('missing_evidence')
      const { packs, report } = evaluate(review, source)
      const release = report.releases[0]
      const asked = questions(packs[0], release.facts, release.findings, new Set(['perspective']))
      expect(asked.some((q) => q.fact.id === 'perspective' && q.state === 'open')).toBe(false)
    }
    // A stale run's old figures are withheld too, even well above the range.
    expect(status(review, ready(30), 'over-partial-retention', true)).toBe('missing_evidence')
    expect(status(review, null, 'over-partial-retention', true)).toBe('missing_evidence')
  })

  it('agrees with the page’s own perspective scale for every objective (back-test of the thresholds)', () => {
    // The pack's parameters and vqo.ts's perspective ranges are two copies of the 2013 guide's table: a sweep across
    // every class and percentage must find the rule raised exactly where the page says the objective is not met.
    const sweep = Array.from({ length: 401 }, (_, i) => i / 10).concat([1.5, 7, 18, 30, 30.01, 0.01])
    for (const entry of VISUAL_QUALITY_CLASSES) {
      const review = answered(entry.id)
      for (const percent of sweep) {
        const page = assessObjective(percent, entry.id, 'perspective', DEFAULT_VISUAL_QUALITY_THRESHOLDS)
        const rule = status(review, ready(percent), `over-${entry.id}`)
        expect(rule === 'review_required', `${entry.id} at ${percent}%`).toBe(!page.met)
      }
    }
  })

  it('an earlier release without the binding asks the figure instead', () => {
    const past = newReviewCase('view', '2020-06-01', defaults)
    expect(past.selected).toEqual(['bc.omineca.visual-quality@1.1.20140422'])
    const pack = packsOf(past)[0]
    const review = setFact(past, pack, 'vqo', 'Retention')
    const { report } = evaluate(review, ready(12))
    const release = report.releases[0]
    expect(release.findings.find((f) => f.rule === 'over-retention')?.status).toBe('missing_evidence')
    const asked = questions(pack, release.facts, release.findings, new Set())
    expect(asked.some((q) => q.fact.id === 'perspective' && q.state === 'open')).toBe(true)
  })

  it('in a tool that does not run the calculation (the block planner) the figure is asked, as before', () => {
    let review = newReviewCase('block', DATE, defaults)
    const pack = defaults.find((p) => releaseKey(p) === 'bc.omineca.visual-quality@1.2.0') as Pack
    expect(review.selected).toContain(releaseKey(pack))
    review = setFact(review, pack, 'vqo', 'Retention')
    const [inputs] = caseInputs([pack], review, [], { measures: [] })
    expect(inputs.facts.some((f) => f.id === 'perspective')).toBe(false)
    const release = assess(DATE, [pack], [inputs]).releases[0]
    const asked = questions(pack, release.facts, release.findings, new Set())
    expect(asked.some((q) => q.fact.id === 'perspective' && q.state === 'open')).toBe(true)
  })

  it('offers the landform’s objective for the vqo question, never sets it', () => {
    const pack = packsOf(newReviewCase('view', DATE, defaults))[0]
    expect(objectiveOffer(null, pack)).toBeNull()
    const offer = objectiveOffer({ name: 'Tabor face', objectiveId: 'retention' }, pack)
    expect(offer).toMatchObject({ fact: 'vqo', value: 'Retention' })
    expect(offer!.basis).toContain('Tabor face')
    expect(viewCase(undefined, DATE, defaults).sets).toEqual({})
  })

  it('keeps the case on the VIA review record through a save and read back', () => {
    const review = answered('modification')
    const read = parseViaReview({ legal: review })
    expect(read?.legal).toEqual(review)
    expect(parseViaReview({})?.legal).toBeUndefined()
    expect(parseViaReview({ legal: { date: 'soon', selected: [] } })?.legal).toBeUndefined()
  })

  it('1.2.0 evaluates exactly as 1.1.0 wherever the figure is typed (every answer combination)', () => {
    const v11 = defaults.find((p) => releaseKey(p) === 'bc.omineca.visual-quality@1.1.0')!
    const v12 = defaults.find((p) => releaseKey(p) === 'bc.omineca.visual-quality@1.2.0')!
    const without = (p: Pack, keys: string[]) =>
      Object.fromEntries(Object.entries(p).filter(([key]) => !keys.includes(key)))
    const rest12 = without(v12, ['spatialBindings', 'version', 'description'])
    const rest11 = without(v11, ['version', 'description'])
    expect(rest12).toEqual(rest11)
    const choice = (id: string) => [null, ...(v11.facts.find((f) => f.id === id)!.choices ?? [])]
    let combinations = 0
    for (const vqo of choice('vqo'))
      for (const order of choice('vqo-order'))
        for (const scenic of [null, true, false])
          for (const perspective of [null, 0, 1.5, 1.6, 7, 7.1, 18, 18.1, 30, 30.1, 60]) {
            const facts = [
              { id: 'vqo', value: vqo },
              { id: 'vqo-order', value: order },
              { id: 'scenic-no-vqo', value: scenic },
              { id: 'perspective', value: perspective },
            ]
            const set = (p: Pack) => ({
              format: 'pgmaps-legal-facts/v1' as const,
              pack: p.id,
              version: p.version,
              source: 'test',
              facts,
            })
            const old = assess(DATE, [v11], [set(v11)]).releases[0].findings.map((f) => f.status)
            const typed = caseInputs(
              [v12],
              { selected: [releaseKey(v12)], date: DATE, sets: { [releaseKey(v12)]: set(v12) } },
              [],
              {
                measures: [],
              },
            )
            const now = assess(DATE, [v12], typed).releases[0].findings.map((f) => f.status)
            expect(now).toEqual(old)
            combinations++
          }
    expect(combinations).toBeGreaterThan(1000)
  })
})
