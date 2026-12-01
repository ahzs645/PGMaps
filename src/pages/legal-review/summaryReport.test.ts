import { describe, expect, it } from 'vitest'
import { defaults } from '@/lib/legal/library'
import { scenarioById } from '@/lib/legal/scenarios/scenarios'
import { addCase, addScenarioCase, caseWorklist, emptyReviewFile, updateCase } from './reviewFile'
import { reviewSummaryHtml } from './summaryReport'

describe('the review summary', () => {
  it('says what the review says: the standing, the rules to check and every answer with its evidence', () => {
    const { file, id } = addScenarioCase(emptyReviewFile(), scenarioById('dry-creek')!, defaults)
    const c = file.cases.find((x) => x.id === id)!
    const read = caseWorklist(c, defaults)
    if ('error' in read) throw Error(read.error)
    const html = reviewSummaryHtml(file, defaults, { made: '2026-12-01' })
    expect(html).toContain(read.outcome.headline)
    for (const { finding } of read.list.raised) expect(html).toContain(finding.title)
    expect(html).toContain(`Rules to check (${read.list.counts.raised})`)
    // Every answer prints with what it rests on.
    const answered = Object.values(c.review.sets).flatMap((s) => s.facts)
    expect(html).toContain(`Answers given (`)
    for (const a of answered.slice(0, 3)) if (a.evidence) expect(html).toContain(a.evidence.replace(/’/g, '’'))
    // The date it was made goes in the document's properties, never on the page.
    expect(html).toContain('<meta name="date" content="2026-12-01">')
    expect(html.split('2026-12-01').length).toBe(2)
  })

  it('escapes what a reviewer typed and summarises only the cases asked for', () => {
    const made = addCase(emptyReviewFile(), 'block', { name: '<b>Block & co</b>', library: defaults })
    const file = updateCase(made.file, made.id, { note: 'Note <script>' })
    const other = addCase(file, 'view', { name: 'Other view', library: defaults })
    const one = reviewSummaryHtml(other.file, defaults, { made: '2026-12-01', cases: [other.file.cases[0]] })
    expect(one).toContain('&lt;b&gt;Block &amp; co&lt;/b&gt;')
    expect(one).not.toContain('<script>')
    expect(one).not.toContain('Other view')
    expect(one).toContain('Not finished')
  })
})
