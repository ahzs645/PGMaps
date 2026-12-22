import { describe, expect, it } from 'vitest'
import { defaults } from '@/lib/legal/library'
import { scenarioById } from '@/lib/legal/scenarios/scenarios'
import { addCase, addScenarioCase, caseWorklist, emptyReviewFile, updateCase } from './reviewFile'
import { writeDocx } from 'document-kit/docx'
import { writeHtml } from 'document-kit/html'
import { addPitProject } from './gravelPit'
import { reviewSummaryDocument, reviewSummaryHtml, STATUS_STYLE } from './summaryReport'

// The page as Save & export writes it: the summary's document through document-kit's own HTML writer.
const kit = { writeHtml }

describe('the review summary', () => {
  it('says what the review says: the standing, the rules to check and every answer with its evidence', () => {
    const { file, id } = addScenarioCase(emptyReviewFile(), scenarioById('dry-creek')!, defaults)
    const c = file.cases.find((x) => x.id === id)!
    const read = caseWorklist(c, defaults)
    if ('error' in read) throw Error(read.error)
    const html = reviewSummaryHtml(kit, file, defaults, { made: '2026-12-01' })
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

  it('says which law it assumes unchanged, and only then', () => {
    const on = (date: string) =>
      reviewSummaryHtml(kit, addCase(emptyReviewFile(), 'block', { library: defaults, date }).file, defaults, {
        made: '2026-12-01',
      })
    const later = on('2031-01-01')
    expect(later).toContain('Assumes the law has not changed since it was last checked')
    expect(later).toContain('(assumed unchanged since)')
    expect(on('2026-11-28')).not.toContain('Assumes the law')
  })

  it('escapes what a reviewer typed and summarises only the cases asked for', () => {
    const made = addCase(emptyReviewFile(), 'block', { name: '<b>Block & co</b>', library: defaults })
    const file = updateCase(made.file, made.id, { note: 'Note <script>' })
    const other = addCase(file, 'view', { name: 'Other view', library: defaults })
    const one = reviewSummaryHtml(kit, other.file, defaults, { made: '2026-12-01', cases: [other.file.cases[0]] })
    expect(one).toContain('&lt;b&gt;Block &amp; co&lt;/b&gt;')
    expect(one).not.toContain('<script>')
    expect(one).not.toContain('Other view')
    expect(one).toContain('Not finished')
  })

  it('is one document-kit document: a section a case, the standing in its own style, and a Word file from the same blocks', async () => {
    const { file } = addScenarioCase(emptyReviewFile(), scenarioById('dry-creek')!, defaults)
    const both = addCase(file, 'view', { name: 'Other view', library: defaults }).file
    const document = reviewSummaryDocument(both, defaults, { made: '2026-12-01' })
    expect(document.sections).toHaveLength(2)
    for (const section of document.sections) {
      expect(section.body[0]).toMatchObject({ type: 'heading', level: 1 })
      expect(section.body.filter((b) => b.type === 'paragraph' && b.style === STATUS_STYLE)).toHaveLength(1)
    }
    // The page carries no stylesheet of this tool's own: its look is the kit's, from the document's theme and styles.
    const html = reviewSummaryHtml(kit, both, defaults, { made: '2026-12-01' })
    expect(html).toContain(`dk-ps-${STATUS_STYLE}`)
    expect(html.match(/<section class="dk-sheet/g)).toHaveLength(2)
    const docx = await writeDocx({ ...document, metadata: { ...document.metadata, created: '2026-12-01T00:00:00Z' } })
    expect(String.fromCharCode(...docx.slice(0, 2))).toBe('PK')
    expect(docx.length).toBeGreaterThan(5000)
  })

  it('prints a gravel pit footprint’s evidence review: its checks, the records still needed and their sources', () => {
    const made = addPitProject(emptyReviewFile(), defaults, '2026-12-09')
    const html = reviewSummaryHtml(kit, made.file, defaults, { made: '2026-12-10' })
    expect(html).toContain('Mapped evidence')
    expect(html).toContain('Project checks')
    expect(html).toMatch(/Title and permit records · \d+ still needed/)
    expect(html).toContain('This footprint has no saved map read.')
    expect(html).toContain(`dk-ps-${STATUS_STYLE}`)
    // Sources stay links.
    expect(html).toMatch(/<a href="https:\/\/[^"]+"/)
  })
})
