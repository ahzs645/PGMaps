import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { FORM_INPUT_CLASS, FormField, StyledSelect } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { chooseRelease } from '@/lib/legal/review/caseEdits'
import { dateStanding } from '../../../packages/legal-rules/src/releaseWindow'
import { changeReviewDate, dateCoverageText, moveToRelease, PROFILE_RELEASES } from '@/lib/legal/review/releaseHistory'
import type { ReviewCase } from '@/lib/legal/review/reviewCase'
import { REVIEW_SCOPES } from '@/lib/legal/review/scopes'
import { cn } from '@/lib/utils'
import { placeOn } from '@/pages/legal-workbench/packageIndex'
import { releaseKey, type Pack } from '../../../packages/legal-rules/src/contract'
import { caseReleases, type CaseReleaseRow } from './caseReleaseRows'
import { pitEvidence } from './gravelPit'
import { pitSourceNote } from './pit/types'
import type { LegalCase } from './reviewFile'

type Span = { from: string; through: string }

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`
const windowText = (r: { from: string; through: string }) =>
  r.from === r.through ? r.from : `${r.from} to ${r.through}`

/** The years a span covers, a handful of them, for the axis over the timelines. */
function axisYears(span: Span): number[] {
  const a = Number(span.from.slice(0, 4))
  const b = Number(span.through.slice(0, 4))
  const step = b - a > 14 ? 5 : b - a > 6 ? 2 : 1
  const years: number[] = []
  for (let y = a; y < b; y += step) years.push(y)
  return years
}

function Axis({ span }: { span: Span }) {
  return (
    <div className="relative h-3 font-mono text-3xs leading-none text-muted-foreground" aria-hidden="true">
      {axisYears(span).map((y, i) => (
        <span
          key={y}
          className={cn('absolute top-0', i > 0 && '-translate-x-1/2')}
          style={{ left: `${placeOn(span, `${y}-01-01`)}%` }}
        >
          {y}
        </span>
      ))}
    </div>
  )
}

/** An instrument's releases along the years: the one in use solid, the others pale, the case's date a line. */
function Timeline({ row, span, date }: { row: CaseReleaseRow; span: Span; date: string }) {
  return (
    <div
      className="relative h-3 rounded-sm bg-muted"
      role="img"
      aria-label={`${row.title}: ${row.releases
        .filter((r) => r.listed || r.inUse)
        .map((r) => `${r.pack.version} ${windowText(r)}`)
        .join('; ')}. Case date ${date}.`}
    >
      {row.releases
        .filter((r) => r.listed || r.inUse)
        .map((r) => {
          const left = placeOn(span, r.from)
          const right = placeOn(span, r.through)
          return (
            <i
              key={r.key}
              title={`${r.pack.version}: ${windowText(r)}${r.inUse ? ' · in use' : ''}`}
              className={cn(
                'absolute inset-y-0.5 block min-w-[3px] rounded-sm',
                r.inUse ? 'inset-y-0 bg-primary' : 'bg-info/45',
              )}
              style={{ left: `${left}%`, width: `${Math.max(0.5, right - left)}%` }}
            />
          )
        })}
      <i
        title={`Case date ${date}`}
        className="absolute -inset-y-1 block w-0.5 bg-danger"
        style={{ left: `${placeOn(span, date)}%` }}
      />
    </div>
  )
}

function ReleaseRowCard({
  row,
  span,
  date,
  onUse,
}: {
  row: CaseReleaseRow
  span: Span
  date: string
  onUse: (instrument: string, release: Pack | null) => void
}) {
  const { coverage } = row
  const covered = coverage.kind === 'covered'
  const unused = coverage.kind === 'unused'
  const assumed = coverage.kind === 'covered' && dateStanding(coverage.pack, date) === 'assumed'
  return (
    <li
      className="space-y-1.5 rounded-md border border-border bg-card p-2.5 text-xs"
      data-instrument={row.instrument}
      data-coverage={coverage.kind}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
        <p className="min-w-40 flex-1 text-sm font-medium leading-5 text-foreground">{row.title}</p>
        <div className="w-64 max-w-full">
          <StyledSelect
            aria-label={`Release of ${row.title}`}
            value={row.chosen ? releaseKey(row.chosen) : ''}
            options={[
              { value: '', label: 'Not used' },
              ...row.releases.map((r) => ({
                value: r.key,
                label: `${r.pack.version} · ${windowText(r)}${r.listed ? '' : ' · superseded'}`,
              })),
            ]}
            onValueChange={(key) => onUse(row.instrument, row.releases.find((r) => r.key === key)?.pack ?? null)}
          />
        </div>
      </div>
      <Timeline row={row} span={span} date={date} />
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-muted-foreground">
        <Badge tone={assumed ? 'info' : covered ? 'success' : unused ? 'neutral' : 'warning'} size="sm">
          {assumed ? 'Assumed unchanged' : covered ? 'Holds the date' : unused ? 'Not used' : 'Not assessed'}
        </Badge>
        <span>
          {covered && row.chosen && (
            <>
              {assumed ? (
                dateCoverageText(coverage, date)
              ) : (
                <>
                  Release {row.chosen.version} covers{' '}
                  {windowText(row.releases.find((r) => r.inUse) ?? { from: date, through: date })} ·
                </>
              )}{' '}
              {plural(row.rules, 'rule')} assessed.
            </>
          )}
          {!covered && !unused && (
            <>
              {dateCoverageText(coverage, date)} {plural(row.rules, 'rule is', 'rules are')} not assessed.
            </>
          )}
          {unused && 'Its rules are left out of this case.'}
        </span>
      </p>
      {coverage.kind === 'other' && (
        <Button size="xs" variant="outline" onClick={() => onUse(row.instrument, coverage.holds)}>
          Read it on release {coverage.holds.version}
        </Button>
      )}
      {row.releases.length > 1 && (
        <DisclosureRow title={`All ${row.releases.length} releases`} contentClassName="space-y-0">
          <ul className="divide-y divide-border">
            {row.releases.map((r) => (
              <li key={r.key} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5">
                <span className="font-mono text-2xs text-foreground">{r.pack.version}</span>
                <span className="text-muted-foreground">{windowText(r)}</span>
                <span className="text-muted-foreground">· {plural(r.pack.rules.length, 'rule')}</span>
                {r.current && (
                  <Badge tone="neutral" size="xs">
                    current
                  </Badge>
                )}
                {!r.listed && (
                  <Badge tone="neutral" size="xs" title="Kept so earlier records replay; a new case is not given it">
                    superseded
                  </Badge>
                )}
                {r.holds && (
                  <Badge tone="success" size="xs">
                    holds the date
                  </Badge>
                )}
                <span className="ml-auto">
                  {r.inUse ? (
                    <span className="font-medium text-foreground">In use</span>
                  ) : (
                    <Button
                      size="2xs"
                      variant="outline"
                      aria-label={`Use ${row.title} ${r.pack.version}`}
                      onClick={() => onUse(row.instrument, r.pack)}
                    >
                      Use
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </DisclosureRow>
      )}
    </li>
  )
}

/**
 * The law one case is read against, on its date: each instrument of the case's scope with the
 * release in use along a shared time axis, whether that release holds the date, and what to do when
 * it does not. Instruments whose rules were not assessed come first. The whole library, its rules
 * and its questions are the rules workbench's; this pane only answers "is this case read against
 * the right text for its date?".
 */
export function CaseReleases({
  legalCase,
  library,
  onChange,
  testId,
}: {
  legalCase: LegalCase | undefined
  library: readonly Pack[]
  onChange: (id: string, review: ReviewCase) => void
  testId?: string
}) {
  const [showCovered, setShowCovered] = useState(true)
  if (!legalCase)
    return (
      <div className="p-3" data-testid={testId}>
        <InlineAlert tone="info">Choose or add a case in Cases to see the releases it is read against.</InlineAlert>
      </div>
    )
  const { review } = legalCase
  if (legalCase.pitPart) {
    const evidence = pitEvidence(legalCase)
    const sources = new Map(evidence.checks.flatMap((check) => check.sources.map((s) => [s.url, s.label] as const)))
    return (
      <div className="space-y-3 p-3" data-testid={testId}>
        <FormField label="Legal assessment date" className="w-44">
          <input
            type="date"
            className={FORM_INPUT_CLASS}
            value={review.date}
            onChange={(e) => e.target.value && onChange(legalCase.id, { ...review, date: e.target.value })}
          />
        </FormField>
        <p className="text-xs" data-testid="case-releases-summary">
          Pit and access checks, version {evidence.checkVersion}. {pitSourceNote(review.date)}
        </p>
        <DisclosureRow title="Sources for this footprint" summary={String(sources.size)}>
          <ul className="space-y-1 text-xs">
            {Array.from(sources, ([url, label]) => (
              <li key={url}>
                <a className="underline" href={url} target="_blank" rel="noreferrer">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </DisclosureRow>
      </div>
    )
  }
  const view = caseReleases(legalCase.scope, review, library)
  // A release chosen here takes the answers the release it replaces was asked the same way, as a date change does.
  const onUse = (instrument: string, release: Pack | null) =>
    onChange(legalCase.id, release ? moveToRelease(review, release, library) : chooseRelease(review, instrument, null))
  const used = view.rows.length - view.unused.length
  const group = (title: string, rows: CaseReleaseRow[], help?: string) =>
    rows.length > 0 && (
      <section className="space-y-1.5" aria-label={title}>
        <h4 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
          {title}
          <span className="font-normal tabular-nums text-muted-foreground">{rows.length}</span>
          {help && <InfoTip label={`About ${title.toLowerCase()}`}>{help}</InfoTip>}
        </h4>
        <ul className="space-y-1.5">
          {rows.map((row) => (
            <ReleaseRowCard key={row.instrument} row={row} span={view.span} date={review.date} onUse={onUse} />
          ))}
        </ul>
      </section>
    )
  return (
    <div className="space-y-3 p-3" data-testid={testId}>
      <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
        <FormField
          label="Legal assessment date"
          className="w-44 shrink-0"
          hintAction={
            <InfoTip label="About the releases a case reads">
              Each instrument is read on the release whose stored text was in force on this date; changing the date
              moves each to the release that holds it. An instrument with no release for the date is not assessed, which
              is not the same as not applying. A release chosen here takes the answers the one it replaces was asked the
              same way.
            </InfoTip>
          }
        >
          <input
            type="date"
            className={FORM_INPUT_CLASS}
            value={review.date}
            onChange={(e) =>
              e.target.value &&
              onChange(legalCase.id, changeReviewDate(review, e.target.value, PROFILE_RELEASES, library))
            }
          />
        </FormField>
        <p className="min-w-0 pb-1.5 text-xs text-muted-foreground" data-testid="case-releases-summary">
          <span className="font-medium text-foreground">
            {view.covered.length} of {used}
          </span>{' '}
          {used === 1 ? 'instrument' : 'instruments'} read on this date
          {view.uncovered.length > 0 && <> · {plural(view.rulesNotAssessed, 'rule')} not assessed</>}
        </p>
      </div>
      {view.rows.length > 0 && (
        <div className="space-y-1 px-2.5" aria-hidden="true">
          <Axis span={view.span} />
          <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-2xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <i className="block h-2 w-3 rounded-sm bg-primary" />
              Release in use
            </span>
            <span className="inline-flex items-center gap-1">
              <i className="block h-2 w-3 rounded-sm bg-info/45" />
              Other releases
            </span>
            <span className="inline-flex items-center gap-1">
              <i className="block h-3 w-0.5 bg-danger" />
              {review.date}
            </span>
          </p>
        </div>
      )}
      {group(
        'Not assessed on this date',
        view.uncovered,
        'No release in use holds the date. Where another release does, read the case on it; where none does, the rules stay unassessed until the law as it stood then is stored.',
      )}
      {view.covered.length > 0 && view.uncovered.length > 0 && (
        <DisclosureRow
          title={`Read on this date (${view.covered.length})`}
          open={showCovered}
          onOpenChange={setShowCovered}
          contentClassName="space-y-1.5"
        >
          <ul className="space-y-1.5">
            {view.covered.map((row) => (
              <ReleaseRowCard key={row.instrument} row={row} span={view.span} date={review.date} onUse={onUse} />
            ))}
          </ul>
        </DisclosureRow>
      )}
      {view.uncovered.length === 0 && group('Read on this date', view.covered)}
      {group('Not used', view.unused)}
      {!view.rows.length && (
        <p className="text-xs text-muted-foreground">
          The profile lists no releases for {REVIEW_SCOPES[legalCase.scope].label.toLowerCase()} cases yet.
        </p>
      )}
      <p className="border-t border-border pt-2 text-xs">
        <Link
          className="underline"
          to="/dev/legal-rules?tab=packages"
          title="Every package’s rules, exceptions and questions, and installing other releases"
        >
          Packages in the rules workbench
        </Link>
      </p>
    </div>
  )
}
