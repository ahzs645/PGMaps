/**
 * The review as a document to hand on: one page per case, read from the same worklist and standing
 * the review shows (`caseWorklist`), laid out as screening tools that hand a result on lay theirs out
 * (a status line, what was reviewed, what to check and what to do, what applies, what is still open,
 * what was ruled out and why, every answer with what it rests on, and the limits). Nothing here
 * decides a rule: it prints what the evaluator found.
 *
 * DOM- and network-free.
 */
import { releaseKey, type Fact, type Pack } from '../../../packages/legal-rules/src/contract'
import { releaseWindow } from '../../../packages/legal-rules/src/releaseWindow'
import { pitEvidence, pitRecordSources } from './gravelPit'
import { pitHitGroups } from './pit/ground'
import { pitAnswerLabel, pitSourceNote, PIT_CHECK_LABELS } from './pit/types'
import { escapeHtml as h } from '@/lib/escapeHtml'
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

const STYLE = `
body { font: 10.5pt/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1a1a1a; margin: 0; background: #fff; }
.case { max-width: 46rem; margin: 0 auto; padding: 2rem 2.25rem; break-after: page; }
.case:last-child { break-after: auto; }
h1 { font-size: 16pt; margin: 0 0 .15rem; }
h3 { font-size: 10.5pt; margin: .9rem 0 .15rem; break-after: avoid; }
p { margin: .4rem 0; }
h2 { font-size: 11pt; margin: 1.4rem 0 .4rem; padding-bottom: .2rem; border-bottom: 1px solid #d4d4d4; }
.meta { color: #555; margin: 0 0 .9rem; }
.status { border: 1px solid #c9c9c9; border-radius: 6px; padding: .6rem .8rem; margin: .4rem 0 0; }
.status strong { font-size: 11.5pt; }
.status ol { margin: .35rem 0 0 1.1rem; padding: 0; }
table { width: 100%; border-collapse: collapse; margin: .2rem 0; }
th, td { text-align: left; vertical-align: top; padding: .3rem .4rem; border-bottom: 1px solid #e5e5e5; }
th { font-weight: 600; color: #444; font-size: 9.5pt; }
.muted { color: #666; }
.small { font-size: 9pt; }
ul.plain { list-style: none; margin: 0; padding: 0; }
ul.plain li { padding: .15rem 0; }
.none { color: #666; font-style: italic; }
@page { margin: 14mm; }
`

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const window = (p: Pack) => {
  const w = releaseWindow(p)
  return `${w.from} to ${w.through}`
}
const askOf = (pack: Pack, fact: Fact) => plainQuestion(pack.id, fact.id) ?? splitQuestion(fact.label).ask

function pitCaseSection(c: LegalCase): string {
  const evidence = pitEvidence(c)
  const ground = caseGroundState(c)
  const mapDate =
    ground.kind === 'current'
      ? `DataBC read on ${ground.read.readOn} for a ${ground.read.footprintHa.toFixed(3)} ha footprint.${evidence.asOf ? ` Layers with date fields were screened for ${evidence.asOf}.` : ' Layers describe the records available on the read date.'}`
      : ground.kind === 'stale'
        ? `Earlier map evidence requires a new lookup. ${ground.why}`
        : 'This footprint has no saved map read.'
  const sections = [
    `<h1>${h(c.name)}</h1><p class="meta">${h(caseScopeLabel(c))} · assessment date ${h(c.review.date)}</p>`,
    c.note && `<p>${h(c.note)}</p>`,
    `<p class="status"><strong>${h(evidence.ownership)}</strong><br>${evidence.outstanding} supporting records still needed.</p>`,
    `<h2>Mapped evidence</h2><p>${h(mapDate)}</p>`,
    ...evidence.layers.map(
      (layer) =>
        `<div><strong><a href="${h(layer.url)}">${h(layer.title)}</a></strong> · ${h(layer.status)}${layer.message ? `<br><span class="muted">${h(layer.message)}</span>` : ''}${pitHitGroups(
          layer.hits,
        )
          .map(
            (group) =>
              `${group.label ? `<p class="small"><strong>${h(group.label)}</strong></p>` : ''}<ul>${group.hits.map((hit) => `<li>${h(hit.id)} · ${h(hit.description)}</li>`).join('')}</ul>`,
          )
          .join('')}</div>`,
    ),
    `<h2>Project checks</h2><p>Version ${h(evidence.checkVersion)}. ${h(pitSourceNote(c.review.date))}</p>`,
    ...evidence.checks.map((check) => {
      const inputs = (check.inputs ?? []).map(
        (input) => `<li>${h(input.label)} · ${h(pitAnswerLabel(input, evidence.answers[input.id]))}</li>`,
      )
      const sources = check.sources.map((s) => `<a href="${h(s.url)}">${h(s.label)}</a>`)
      return `<div data-pit-check="${h(check.id)}"><h3>${h(check.title)}</h3><p><strong>${h(PIT_CHECK_LABELS[check.status])}</strong> · ${h(check.detail)}</p>${inputs.length ? `<ul>${inputs.join('')}</ul>` : ''}<p class="small">${sources.join(' · ')}</p></div>`
    }),
    `<h2>Title and permit records · ${evidence.outstanding} still needed</h2><ul>${evidence.records.map((r) => `<li>${h(r.request)} · ${r.reference.trim() ? 'Reference recorded: ' + h(r.reference) : 'Still needed'}</li>`).join('')}</ul>`,
    `<p class="small">${pitRecordSources.map((s) => `<a href="${h(s.url)}">${h(s.label)}</a>`).join(' · ')}</p>`,
    evidence.otherReferences.length > 0 &&
      `<h2>Other references saved for this footprint and date</h2><ul>${evidence.otherReferences.map((r) => `<li>${h(r.id)} · ${h(r.reference)}</li>`).join('')}</ul>`,
  ]
  return `<section class="case" data-case="${h(c.id)}">${sections.filter(Boolean).join('\n')}</section>`
}

function caseSection(c: LegalCase, library: readonly Pack[]): string {
  if (c.pitPart) return pitCaseSection(c)
  const scope = REVIEW_SCOPES[c.scope]
  const read = caseWorklist(c, library)
  const head = `<h1>${h(c.name)}</h1><p class="meta">${h(scope.label)} · legal assessment date ${h(c.review.date)}</p>`
  if ('error' in read)
    return `<section class="case">${head}<p class="status"><strong>Not evaluated</strong><br>${h(read.error)}</p></section>`
  const { list, outcome } = read
  const packs = casePacks(c, library)
  const parts: string[] = [head]

  parts.push(
    `<div class="status" data-outcome="${outcome.kind}"><strong>${h(outcome.headline)}</strong><ol>${outcome.next
      .map((s) => `<li>${h(s)}</li>`)
      .join('')}</ol></div>`,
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
    `<h2>What was reviewed</h2><table><thead><tr><th>Instrument</th><th>Release</th><th>Its text covers</th></tr></thead><tbody>${packs
      .map(
        (p) =>
          `<tr><td>${h(p.title)}</td><td>${h(p.version)}</td><td>${h(window(p))}${list.notAssessed.some((g) => g.gap.pack === p) ? ' <span class="muted">(not the case’s date)</span>' : ''}</td></tr>`,
      )
      .join('')}</tbody></table><p>${h(groundLine)}</p>${notRead.map((l) => `<p class="muted">${h(l)}</p>`).join('')}${
      c.note ? `<p class="muted">${h(c.note)}</p>` : ''
    }`,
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
      `<h2>Proponent and approval pathways</h2><p>${h(context || 'Case details pending')}</p><p>${route.confirm ? '<strong>Confirm authority.</strong> ' : ''}${h(route.notice)}</p>`,
    )
    parts.push(
      ...route.steps.map((step) => {
        const record = approval.records?.[step.id]?.record
        const evidence =
          record &&
          [record.by, record.date, record.reference, record.area, record.conditions].filter(Boolean).join(' · ')
        return `<p><strong>${h(step.title)}</strong> · ${h(step.authority)}<br>${h(step.status)}${evidence ? ` · ${h(evidence)}` : ''}${step.waitingOnConsent ? '<br>Consent to apply is still outstanding.' : ''}<br>${[
          step.law,
          step.matrix,
        ]
          .filter((s) => s !== undefined)
          .map((s) => `<a href="${h(s.url)}">${h(s.label)}</a>`)
          .join(' · ')}</p>`
      }),
    )
  }

  // Rules to check: what each says and what to do, with any exception claimed.
  parts.push(`<h2>Rules to check (${list.counts.raised})</h2>`)
  parts.push(
    list.raised.length
      ? `<table><thead><tr><th>Rule</th><th>What it says</th><th>What to do</th></tr></thead><tbody>${list.raised
          .map(({ pack, finding }) => {
            const rule = pack.rules.find((r) => r.id === finding.rule)
            const exception = 'exception' in finding ? finding.exception : undefined
            return `<tr><td><strong>${h(finding.title)}</strong><br><span class="small muted">${h(pack.title)} · ${h(finding.source.title)}, ${h(finding.provision)}</span></td><td>${h(rule?.finding ?? '')}${
              exception
                ? `<br><span class="small"><strong>${h(STANDING_WORDS[exception.standing])}:</strong> ${h(exception.label)} (${h(exception.provision)})</span>`
                : ''
            }</td><td>${(rule?.actions ?? []).map((a) => h(a.description)).join('<br>')}</td></tr>`
          })
          .join('')}</tbody></table>`
      : `<p class="none">No rule is raised to check on the answers given.</p>`,
  )

  if (list.applies.length)
    parts.push(
      `<h2>Laws that apply (${list.counts.applies})</h2><ul class="plain">${list.applies
        .map(
          ({ pack, finding, why }) =>
            `<li><strong>${h(finding.title)}</strong> <span class="small muted">${h(pack.title)}, ${h(finding.provision)}</span><br><span class="small">${h(why)}</span></li>`,
        )
        .join('')}</ul>`,
    )

  if (list.counts.questions)
    parts.push(
      `<h2>Questions still open (${list.counts.questions})</h2><table><thead><tr><th>Question</th><th>Asked by</th><th>Rules waiting</th></tr></thead><tbody>${list.open
        .flatMap((g) => g.questions)
        .map(
          (w) =>
            `<tr><td>${h(askOf(w.pack, w.question.fact))}</td><td>${h(w.pack.title)}</td><td class="small">${h(
              w.decides.map((d) => d.title).join('; '),
            )}</td></tr>`,
        )
        .join('')}</tbody></table>`,
    )

  if (list.notAssessed.length)
    parts.push(
      `<h2>Not assessed on ${h(c.review.date)} (${list.counts.notAssessed})</h2><ul class="plain">${list.notAssessed
        .map(
          ({ gap }) =>
            `<li>${h(gap.pack.title)} ${h(gap.pack.version)}: ${plural(gap.rules, 'rule')}. Its text covers ${h(window(gap.pack))}. Not assessed is not the same as not applying.</li>`,
        )
        .join('')}</ul>`,
    )

  const settled = list.settled.flatMap(({ pack, findings }) => findings.map((f) => ({ pack, f })))
  parts.push(
    `<h2>Ruled out on the answers given (${settled.length})</h2>${
      settled.length
        ? `<table><thead><tr><th>Rule</th><th>Instrument</th><th>Why</th></tr></thead><tbody>${settled
            .map(
              ({ pack, f }) =>
                `<tr><td>${h(f.title)} <span class="small muted">${h(f.provision)}</span></td><td class="small">${h(pack.title)}</td><td class="small">${h(STATUS_WORDS[f.status])}</td></tr>`,
            )
            .join('')}</tbody></table>`
        : '<p class="none">No rule is settled yet.</p>'
    }`,
  )

  // Every answer, under the release that holds it, with what it rests on.
  const answers = packs.flatMap((p) =>
    (c.review.sets[releaseKey(p)]?.facts ?? []).flatMap((a) => {
      const fact = p.facts.find((f) => f.id === a.id)
      return fact ? [{ p, fact, a }] : []
    }),
  )
  parts.push(
    `<h2>Answers given (${answers.length})</h2>${
      answers.length
        ? `<table><thead><tr><th>Question</th><th>Answer</th><th>Rests on</th></tr></thead><tbody>${answers
            .map(
              ({ p, fact, a }) =>
                `<tr><td>${h(askedAs(p.id, fact).replace(/:$/, ''))}<br><span class="small muted">${h(p.title)}</span></td><td>${h(formatValue(fact, a.value))}</td><td class="small">${h(a.evidence ?? '')}</td></tr>`,
            )
            .join('')}</tbody></table>`
        : '<p class="none">No question has been answered.</p>'
    }`,
  )

  parts.push(
    `<h2>Limits</h2><p class="small">The review is advisory: a raised rule asks for review and does not say the case fails, it decides no exception and it approves nothing. Each answer is the reviewer’s; an answer taken from the map rests on public layers as read on the date given, and nothing mapped is not proof that nothing is there. Rules of a release whose text does not cover the assessment date were not assessed.</p>`,
  )
  return `<section class="case" data-case="${h(c.id)}">${parts.join('\n')}</section>`
}

/** The summary of `cases` (every case of the file by default) as one HTML document. */
export function reviewSummaryHtml(
  file: ReviewFile,
  library: readonly Pack[],
  { made, cases = file.cases }: { made: string; cases?: readonly LegalCase[] },
): string {
  const title = file.title ?? 'Legal review'
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${h(title)}</title><meta name="date" content="${h(made)}"><meta name="description" content="Legal review summary: ${plural(cases.length, 'case')}"><style>${STYLE}</style></head><body>${cases
    .map((c) => caseSection(c, library))
    .join('\n')}</body></html>`
}
