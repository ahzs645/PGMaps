import { describe, expect, it } from 'vitest'
import { assess } from '../../../packages/legal-rules/engine/evaluate'
import { parseFacts, parsePack, releaseKey } from '../../../packages/legal-rules/src/contract'
import { defaults } from '@/lib/legal/library'
import { setFact } from '@/lib/legal/review/caseEdits'
import { REVIEW_SCOPES } from '@/lib/legal/review/scopes'
import { SCENARIOS, scenarioById } from '@/lib/legal/scenarios/scenarios'
import {
  addCase,
  addScenarioCase,
  assessCase,
  caseScenario,
  casePacks,
  emptyReviewFile,
  importCases,
  MAX_CASES,
  parseReviewFile,
  readShape,
  removeCase,
  reviewRecord,
  scenarioReviewFile,
  summarize,
  updateCase,
} from './reviewFile'
import { caseStanding } from './standing'

const square = {
  type: 'Polygon' as const,
  coordinates: [
    [
      [-122.8, 53.9],
      [-122.79, 53.9],
      [-122.79, 53.91],
      [-122.8, 53.91],
      [-122.8, 53.9],
    ],
  ],
}

describe('the legal review file', () => {
  it('adds a case in a scope with that scope’s releases, named and numbered by scope', () => {
    let file = emptyReviewFile()
    const a = addCase(file, 'block', { library: defaults })
    file = a.file
    const b = addCase(file, 'crossing', { library: defaults, name: 'Creek 1' })
    file = b.file
    expect(file.cases.map((c) => [c.id, c.name, c.scope])).toEqual([
      ['case-1', 'Block 1', 'block'],
      ['case-2', 'Creek 1', 'crossing'],
    ])
    expect(casePacks(file.cases[0], defaults).map((p) => p.id)).toContain('bc.fppr')
    expect(
      casePacks(file.cases[1], defaults)
        .map((p) => p.id)
        .sort(),
    ).toEqual(['bc.fppr-crossings', 'bc.water-crossings'])
    file = removeCase(file, 'case-1')
    // A new id never repeats one in the file.
    const next = addCase(file, 'block').id
    expect(file.cases.map((c) => c.id)).not.toContain(next)
  })

  it('evaluates a case through the shared evaluator and counts its rules', () => {
    let file = addCase(emptyReviewFile(), 'view', { library: defaults }).file
    const [summary] = summarize(file, defaults)
    expect(summary.raised).toBe(0)
    expect(summary.open + summary.settled + summary.notAssessed).toBeGreaterThan(0)
    // An answer that triggers the objective rule raises it.
    const c = file.cases[0]
    const pack = casePacks(c, defaults)[0]
    file = updateCase(file, c.id, { review: setFact(c.review, pack, 'vqo', 'Retention') })
    const after = summarize(file, defaults)[0]
    expect(after.raised).toBeGreaterThan(0)
    expect(caseStanding(after)).toBe('raised')
  })

  it('a case dated where no release covers it is not assessed, never settled', () => {
    const file = addCase(emptyReviewFile(), 'view', { library: defaults, date: '2030-01-01' }).file
    const [s] = summarize(file, defaults)
    expect(s.notAssessed).toBeGreaterThan(0)
    expect(s.raised + s.open + s.settled).toBe(0)
    expect(caseStanding(s)).toBe('notAssessed')
  })

  it('imports one case a feature, keeping names and leaving out what is not WGS84', () => {
    const data = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: square, properties: { name: 'Block A' } },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [500000, 6000000] }, properties: {} },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [-122.8, 53.9] }, properties: null },
      ],
    }
    const made = importCases(emptyReviewFile(), data, 'crossing', { library: defaults })
    expect(made.added).toHaveLength(2)
    expect(made.skipped).toBe(1)
    expect(made.file.cases.map((c) => c.name)).toEqual(['Block A', 'Stream crossing 2'])
    expect(() => importCases(emptyReviewFile(), { nope: true }, 'block')).toThrow(/GeoJSON/)
    expect(readShape({ type: 'Polygon', coordinates: [[[0, 95]]] })).toBeUndefined()
  })

  it('reads a saved file back, leaving out what it cannot read with a note', () => {
    let file = addCase(emptyReviewFile(), 'block', { library: defaults, shape: square }).file
    file = { ...file, title: 'Spring blocks' }
    const raw = JSON.parse(JSON.stringify(file)) as { cases: unknown[] }
    raw.cases.push({ id: 'case-9', name: 'Broken', scope: 'nowhere', review: {} })
    raw.cases.push({
      ...(raw.cases[0] as object),
      id: 'case-3',
      name: 'Bad shape',
      shape: { type: 'Polygon', coordinates: 'x' },
    })
    const { file: read, notes } = parseReviewFile(raw)
    expect(read.title).toBe('Spring blocks')
    expect(read.cases.map((c) => c.name)).toEqual(['Block 1', 'Bad shape'])
    expect(read.cases[0]).toEqual(file.cases[0])
    expect(read.cases[1].shape).toBeUndefined()
    expect(notes).toHaveLength(2)
    expect(() => parseReviewFile({ format: 'other' })).toThrow()
  })

  it('refuses more cases than a review holds', () => {
    let file = emptyReviewFile()
    for (let i = 0; i < MAX_CASES; i++) file = addCase(file, 'landscape').file
    expect(() => addCase(file, 'landscape')).toThrow(/at most/)
  })

  it('writes a reproducible record whose assessments the workbench reads, never binding', () => {
    const file = addCase(emptyReviewFile(), 'block', { library: defaults, shape: square }).file
    const record = reviewRecord(file, defaults, '2026-11-30T00:00:00Z')
    expect(record.bindingDecision).toBe(false)
    const one = record.cases[0]
    expect('assessment' in one && one.assessment.format).toBe('pgmaps-legal-assessment/v1')
    const direct = assessCase(file.cases[0], defaults)
    if (!('assessment' in direct)) throw Error(direct.error)
    expect(direct.assessment.releases.map((r) => releaseKey(r.pack)).sort()).toEqual(
      [...file.cases[0].review.selected].sort(),
    )
  })

  it('names every scope a case can take', () => {
    expect(Object.keys(REVIEW_SCOPES).sort()).toEqual(['block', 'crossing', 'landscape', 'road', 'view'])
  })

  it('replays: every case in the record recalculates to the same findings from the record alone', () => {
    let file = emptyReviewFile()
    for (const scope of ['block', 'crossing', 'view', 'road', 'landscape'] as const)
      file = addCase(file, scope, { library: defaults }).file
    // Answer the first question of each release so the replay carries real answers.
    file = {
      ...file,
      cases: file.cases.map((c) => {
        let review = c.review
        for (const pack of casePacks(c, defaults)) {
          const fact = pack.facts.find((f) => f.type === 'boolean')
          if (fact) review = setFact(review, pack, fact.id, true)
        }
        return { ...c, review }
      }),
    }
    const record = JSON.parse(JSON.stringify(reviewRecord(file, defaults, '2026-11-30T00:00:00Z')))
    for (const c of record.cases) {
      expect(c.error).toBeUndefined()
      const packs = c.assessment.releases.map((r: { pack: unknown }) => parsePack(r.pack))
      const facts = packs.map((p: ReturnType<typeof parsePack>, i: number) =>
        parseFacts(c.assessment.releases[i].facts, p),
      )
      const again = JSON.parse(JSON.stringify(assess(c.assessment.assessmentDate, packs, facts)))
      expect(again.releases.map((r: { findings: unknown }) => r.findings)).toEqual(
        c.assessment.releases.map((r: { findings: unknown }) => r.findings),
      )
    }
  })
})

describe('example scenarios as cases', () => {
  it('opens every scenario as one review whose findings match what each says to look for', () => {
    const file = scenarioReviewFile(defaults)
    expect(file.cases.map((c) => c.scenario)).toEqual(SCENARIOS.map((s) => s.id))
    const summaries = summarize(file, defaults)
    expect(summaries.every((s) => !s.error)).toBe(true)
    for (const c of file.cases) {
      const s = caseScenario(c)!
      const expected = s.expect.filter((e) => e.date === c.review.date)
      const result = assessCase(c, defaults)
      if ('error' in result) throw Error(result.error)
      for (const e of expected) {
        const release = result.assessment.releases.find((r) => r.pack.id === e.instrument)!
        expect(release.findings.find((f) => f.rule === e.rule)?.status, `${c.name}: ${e.rule}`).toBe(e.status)
      }
      // A scenario raising something counts it in the case's summary.
      if (expected.some((e) => e.status === 'review_required'))
        expect(summaries.find((x) => x.id === c.id)!.raised).toBeGreaterThan(0)
    }
  })

  it('keeps the scenario a case came from through a save, and drops one this build does not have', () => {
    const made = addScenarioCase(emptyReviewFile(), scenarioById('dry-creek')!, defaults, '2013-06-24')
    expect(made.file.cases[0].review.date).toBe('2013-06-24')
    expect(made.file.cases[0].shape).toBeUndefined()
    const back = parseReviewFile(JSON.parse(JSON.stringify(made.file)))
    expect(back.file.cases[0].scenario).toBe('dry-creek')
    const stale = parseReviewFile({ ...made.file, cases: [{ ...made.file.cases[0], scenario: 'no-such-scenario' }] })
    expect(stale.file.cases[0].scenario).toBeUndefined()
    expect(reviewRecord(made.file, defaults, '2026-11-30').cases[0]).toMatchObject({ scenario: 'dry-creek' })
  })
})
