import { caseWatersheds } from './reviewFile'
/**
 * The review as a document to hand on: one section per case, read from the same worklist and standing
 * the review shows (`caseWorklist`), laid out as screening tools that hand a result on lay theirs out
 * (a status line, what was reviewed, what to check and what to do, what applies, what is still open,
 * what was ruled out and why, every answer with what it rests on, and the limits). Nothing here
 * decides a rule: it prints what the evaluator found.
 *
 * It is a document-kit document (`docs/document-kit.md`) in PGMaps' plain report theme
 * (`@/lib/documentKit/blocks`): blocks as data, which the kit writes as the HTML page, the Word file
 * and, from the Word file's layout, the PDF, and which the export brand's report look dresses
 * (`src/branding/kitDocumentFiles.ts`, the browser side). Until 14 December 2026
 * this module wrote an HTML string with a stylesheet of its own, which only a browser's print dialog
 * could turn into a PDF and which no brand's table design reached.
 *
 * DOM- and network-free; only the kit's types are imported, and its HTML writer is passed in.
 */
import type { Block, Document, Section } from 'document-kit'
import { releaseKey, type Fact, type Pack } from '../../../packages/legal-rules/src/contract'
import { assumptionLine, assumptionText, dateGapText, lawAssumptions } from '@/lib/legal/review/questions'
import { releaseWindow } from '../../../packages/legal-rules/src/releaseWindow'
import { pitEvidence, pitRecordSources } from './gravelPit'
import { pitHitGroups } from './pit/ground'
import { pitAnswerLabel, pitSourceNote, PIT_CHECK_LABELS } from './pit/types'
import {
  b,
  br,
  heading,
  link,
  linkLine,
  list,
  muted,
  none,
  p,
  REPORT_BOX_RULE,
  REPORT_MUTED as MUTED,
  REPORT_SMALL as SMALL,
  REPORT_THEME,
  small,
  t,
  table,
} from '@/lib/documentKit/blocks'
import { failedByReason } from '@/lib/legal/ground/groundRecord'
import { groundInstrument } from '@/lib/legal/groundInstruments'
import { ACTIVITIES, LAND_STATUSES, PLAN_COVERAGE, PROPONENTS, TENURE_TYPES } from '@/lib/legal/review/approvalCase'
import { approvalReview, districtName } from '@/lib/legal/review/approvalRouting'
import { askedAs, plainQuestion } from '@/lib/legal/review/questionWording'
import { REVIEW_SCOPES } from '@/lib/legal/review/scopes'
import { formatValue, STANDING_WORDS, STATUS_WORDS } from '@/lib/legal/review/wording'
import { splitQuestion } from '@/lib/legal/review/worklist'
import {
  approvalFootprintOf,
  caseGroundState,
  caseScopeLabel,
  caseWorklist,
  casePacks,
  type LegalCase,
  type ReviewFile,
} from './reviewFile'

/** The paragraph style of a case's status line: where the review stands, boxed, with what to do next. */
export const STATUS_STYLE = 'SummaryStatus'
const SUMMARY_STYLES: Document['styles'] = {
  paragraph: [
    {
      id: STATUS_STYLE,
      name: 'Summary status',
      text: { before: 6, after: 8 },
      borders: { top: REPORT_BOX_RULE, bottom: REPORT_BOX_RULE, left: REPORT_BOX_RULE, right: REPORT_BOX_RULE },
      keepLinesTogether: true,
    },
  ],
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const window = (p: Pack) => {
  const w = releaseWindow(p)
  return `${w.from} to ${w.through}`
}
const askOf = (pack: Pack, fact: Fact) => plainQuestion(pack.id, fact.id) ?? splitQuestion(fact.label).ask

function pitCaseBlocks(c: LegalCase): Block[] {
  const evidence = pitEvidence(c)
  const ground = caseGroundState(c)
  const mapDate =
    ground.kind === 'current'
      ? `DataBC read on ${ground.read.readOn} for a ${ground.read.footprintHa.toFixed(3)} ha footprint.${evidence.asOf ? ` Layers with date fields were screened for ${evidence.asOf}.` : ' Layers describe the records available on the read date.'}`
      : ground.kind === 'stale'
        ? `Earlier map evidence requires a new lookup. ${ground.why}`
        : 'This footprint has no saved map read.'
  return [
    heading(1, c.name),
    p(`${caseScopeLabel(c)} · assessment date ${c.review.date}`, { style: 'note' }),
    ...(c.note ? [p(c.note)] : []),
    p([b(evidence.ownership, { size: 11.5 }), br, t(`${evidence.outstanding} supporting records still needed.`)], {
      style: STATUS_STYLE,
    }),
    heading(2, 'Mapped evidence'),
    p(mapDate),
    ...evidence.layers.flatMap((layer): Block[] => [
      p(
        [
          link(layer.title, layer.url, { bold: true }),
          t(` · ${layer.status}`),
          ...(layer.message ? [br, muted(layer.message)] : []),
        ],
        { spacing: { after: 2 } },
      ),
      ...pitHitGroups(layer.hits).flatMap((group): Block[] => [
        ...(group.label ? [p(b(group.label, { size: SMALL }), { spacing: { after: 1 } })] : []),
        list(group.hits.map((hit) => `${hit.id} · ${hit.description}`)),
      ]),
    ]),
    heading(2, 'Project checks'),
    p(`Version ${evidence.checkVersion}. ${pitSourceNote(c.review.date)}`),
    ...evidence.checks.flatMap((check): Block[] => {
      const inputs = (check.inputs ?? []).map(
        (input) => `${input.label} · ${pitAnswerLabel(input, evidence.answers[input.id])}`,
      )
      return [
        heading(3, check.title),
        p([b(PIT_CHECK_LABELS[check.status]), t(` · ${check.detail}`)]),
        ...(inputs.length ? [list(inputs)] : []),
        p(linkLine(check.sources, { size: SMALL }), { style: 'small' }),
      ]
    }),
    heading(2, `Title and permit records · ${evidence.outstanding} still needed`),
    list(
      evidence.records.map(
        (r) => `${r.request} · ${r.reference.trim() ? 'Reference recorded: ' + r.reference : 'Still needed'}`,
      ),
    ),
    p(linkLine(pitRecordSources, { size: SMALL }), { style: 'small' }),
    ...(evidence.otherReferences.length
      ? [
          heading(2, 'Other references saved for this footprint and date'),
          list(evidence.otherReferences.map((r) => `${r.id} · ${r.reference}`)),
        ]
      : []),
  ]
}

function caseBlocks(c: LegalCase, library: readonly Pack[]): Block[] {
  if (c.pitPart) return pitCaseBlocks(c)
  const scope = REVIEW_SCOPES[c.scope]
  const read = caseWorklist(c, library)
  const head: Block[] = [
    heading(1, c.name),
    p(`${scope.label} · legal assessment date ${c.review.date}`, { style: 'note' }),
  ]
  if ('error' in read)
    return [...head, p([b('Not evaluated', { size: 11.5 }), br, t(read.error)], { style: STATUS_STYLE })]
  const { list: work, outcome } = read
  const packs = casePacks(c, library)
  const assumed = lawAssumptions(c.review.date, packs)
  const parts: Block[] = [...head]

  // Where the review stands and what to do next, in one box.
  parts.push(
    p([b(outcome.headline, { size: 11.5 }), ...outcome.next.flatMap((step, i) => [br, t(`${i + 1}. ${step}`)])], {
      style: STATUS_STYLE,
    }),
  )

  // What was reviewed: the releases and their windows, the ground read, the reviewer's note.
  const ground = caseGroundState(c)
  const groundLine =
    ground.kind === 'none'
      ? c.shape
        ? 'The ground under the case’s shape was not read.'
        : 'The case has no shape; nothing was read from the map.'
      : ground.kind === 'stale'
        ? `A ground read is held, but it is out of date: ${ground.why.trim()} Its offers were not used for this summary.`
        : `The ground under the case’s shape (${ground.read.footprintHa.toFixed(1)} ha) was read from DataBC on ${ground.read.readOn}${ground.read.asOf ? `, as it stood on ${ground.read.asOf.date} where each layer’s dates allow` : ''}.`
  const notRead =
    ground.kind === 'current'
      ? failedByReason(ground.read.instruments.filter((r) => r.status === 'failed')).map(
          ({ reason, ids }) =>
            `Not read: ${ids.map((id) => groundInstrument(id)?.label ?? id).join(', ')} (${reason}).`,
        )
      : []
  parts.push(
    heading(2, 'What was reviewed'),
    table(
      ['Instrument', 'Release', 'Its text covers'],
      packs.map((pack) => [
        pack.title,
        pack.version,
        work.notAssessed.some((g) => g.gap.pack === pack && g.gap.side !== 'ended')
          ? [t(window(pack)), muted(' (not the case’s date)')]
          : assumed.some((a) => a.pack === pack)
            ? [t(window(pack)), muted(' (assumed unchanged since)')]
            : window(pack),
      ]),
      [5, 2, 4],
    ),
    ...(assumed.length
      ? [p(assumptionLine(assumed)), ...assumed.filter((a) => a.changed.length).map((a) => p(muted(assumptionText(a))))]
      : []),
    p(groundLine),
    ...notRead.map((line) => p(muted(line))),
    ...(c.note ? [p(muted(c.note))] : []),
  )

  const watersheds = caseWatersheds(c)
  if (watersheds.length)
    parts.push(
      heading(2, 'Watershed screening references'),
      ...watersheds.flatMap((w) => [
        p(b(w.title)),
        p([...w.limits, ...w.reminders].join(' · ')),
        p(muted([w.url, ...(w.links ?? []).map((l) => l.url)].join(' · '))),
      ]),
    )
  const approval = c.review.approval
  if (approval) {
    const { proponent, activity, land, tenure, district, timberSalesPlan } = approval.context
    const context = [
      proponent && PROPONENTS[proponent],
      activity && ACTIVITIES[activity],
      land && LAND_STATUSES[land],
      tenure && TENURE_TYPES[tenure],
      districtName(district),
      timberSalesPlan && `Timber Sales Manager plan coverage — ${PLAN_COVERAGE[timberSalesPlan]}`,
    ]
      .filter(Boolean)
      .join(' · ')
    const route = approvalReview(approval, c.review.date, approvalFootprintOf(c))
    parts.push(
      heading(2, 'Proponent and approval pathways'),
      p(context || 'Case details pending'),
      p([...(route.confirm ? [b('Confirm authority. ')] : []), t(route.notice)]),
      ...route.steps.map((step) => {
        const record = approval.records?.[step.id]?.record
        const evidence =
          record &&
          [record.by, record.date, record.reference, record.area, record.conditions].filter(Boolean).join(' · ')
        const sources = [step.law, step.matrix].filter((s) => s !== undefined)
        return p([
          b(step.title),
          t(` · ${step.authority}`),
          br,
          t(`${step.status}${evidence ? ` · ${evidence}` : ''}`),
          ...(step.waitingOnConsent ? [br, t('Consent to apply is still outstanding.')] : []),
          ...(sources.length ? [br, ...linkLine(sources)] : []),
        ])
      }),
    )
  }

  // Rules to check: what each says and what to do, with any exception claimed.
  parts.push(heading(2, `Rules to check (${work.counts.raised})`))
  parts.push(
    work.raised.length
      ? table(
          ['Rule', 'What it says', 'What to do'],
          work.raised.map(({ pack, finding }) => {
            const rule = pack.rules.find((r) => r.id === finding.rule)
            const exception = 'exception' in finding ? finding.exception : undefined
            return [
              [
                b(finding.title),
                br,
                small(`${pack.title} · ${finding.source.title}, ${finding.provision}`, { color: MUTED }),
              ],
              [
                t(rule?.finding ?? ''),
                ...(exception
                  ? [
                      br,
                      small(`${STANDING_WORDS[exception.standing]}:`, { bold: true }),
                      small(` ${exception.label} (${exception.provision})`),
                    ]
                  : []),
              ],
              (rule?.actions ?? []).flatMap((a, i) => [...(i ? [br] : []), t(a.description)]),
            ]
          }),
          [3, 4, 4],
        )
      : none('No rule is raised to check on the answers given.'),
  )

  if (work.applies.length)
    parts.push(
      heading(2, `Laws that apply (${work.counts.applies})`),
      ...work.applies.map(({ pack, finding, why }) =>
        p([b(finding.title), small(` ${pack.title}, ${finding.provision}`, { color: MUTED }), br, small(why)]),
      ),
    )

  if (work.counts.questions)
    parts.push(
      heading(2, `Questions still open (${work.counts.questions})`),
      table(
        ['Question', 'Asked by', 'Rules waiting'],
        work.open
          .flatMap((g) => g.questions)
          .map((w) => [askOf(w.pack, w.question.fact), w.pack.title, small(w.decides.map((d) => d.title).join('; '))]),
        [5, 3, 4],
      ),
    )

  if (work.notAssessed.length)
    parts.push(
      heading(2, `Not assessed on ${c.review.date} (${work.counts.notAssessed})`),
      ...work.notAssessed.map(({ gap }) =>
        p(
          gap.side === 'ended'
            ? dateGapText(gap)
            : `${gap.pack.title} ${gap.pack.version}: ${plural(gap.rules, 'rule')}. Its text covers ${window(gap.pack)}. Not assessed is not the same as not applying.`,
        ),
      ),
    )

  const settled = work.settled.flatMap(({ pack, findings }) => findings.map((f) => ({ pack, f })))
  parts.push(
    heading(2, `Ruled out on the answers given (${settled.length})`),
    settled.length
      ? table(
          ['Rule', 'Instrument', 'Why'],
          settled.map(({ pack, f }) => [
            [t(f.title), small(` ${f.provision}`, { color: MUTED })],
            small(pack.title),
            small(STATUS_WORDS[f.status]),
          ]),
          [5, 3, 3],
        )
      : none('No rule is settled yet.'),
  )

  // Every answer, under the release that holds it, with what it rests on.
  const answers = packs.flatMap((pack) =>
    (c.review.sets[releaseKey(pack)]?.facts ?? []).flatMap((a) => {
      const fact = pack.facts.find((f) => f.id === a.id)
      return fact ? [{ pack, fact, a }] : []
    }),
  )
  parts.push(
    heading(2, `Answers given (${answers.length})`),
    answers.length
      ? table(
          ['Question', 'Answer', 'Rests on'],
          answers.map(({ pack, fact, a }) => [
            [t(askedAs(pack.id, fact).replace(/:$/, '')), br, small(pack.title, { color: MUTED })],
            formatValue(fact, a.value),
            small(a.evidence ?? ''),
          ]),
          [5, 2, 4],
        )
      : none('No question has been answered.'),
  )

  parts.push(
    heading(2, 'Limits'),
    p(
      'The review is advisory: a raised rule asks for review and does not say the case fails, it decides no exception and it approves nothing. Each answer is the reviewer’s; an answer taken from the map rests on public layers as read on the date given, and nothing mapped is not proof that nothing is there. Rules of a release whose text does not cover the assessment date were not assessed.',
      { style: 'small' },
    ),
  )
  return parts
}

/**
 * The summary of `cases` (every case of the file by default) as one document: a section, and so a new page, for
 * each case. The day it was made is a property of the file (`date`), never words on a page.
 */
export function reviewSummaryDocument(
  file: ReviewFile,
  library: readonly Pack[],
  { made, cases = file.cases }: { made: string; cases?: readonly LegalCase[] },
): Document {
  return {
    metadata: {
      title: file.title ?? 'Legal review',
      description: `Legal review summary: ${plural(cases.length, 'case')}`,
      custom: { date: made },
    },
    theme: REPORT_THEME,
    styles: SUMMARY_STYLES,
    sections: cases.map((c): Section => ({ body: caseBlocks(c, library) })),
  }
}

/** What the summary's page needs of document-kit: its HTML writer (`document-kit/html`), passed in. */
export interface SummaryHtmlKit {
  writeHtml: (document: Document, options?: { responsive?: boolean; offline?: boolean }) => string
}

/** The summary as one self-contained HTML page, as the kit writes the document. */
export function reviewSummaryHtml(
  kit: SummaryHtmlKit,
  file: ReviewFile,
  library: readonly Pack[],
  options: { made: string; cases?: readonly LegalCase[] },
): string {
  return kit.writeHtml(reviewSummaryDocument(file, library, options), { responsive: true })
}
