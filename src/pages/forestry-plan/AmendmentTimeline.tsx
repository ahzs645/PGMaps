import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { InfoTip } from '@/components/ui/info-tip'
import {
  fspChangeDocument,
  fspPageUrl,
  fspRevisionName,
  type FspChange,
  type FspDate,
  type FspRevision,
  type FspText,
} from '@/lib/legal/fspText'
import { cn } from '@/lib/utils'
import { amendmentTimeline, effectOf } from './amendments'

const day = (iso: string) =>
  new Date(iso + 'T00:00').toLocaleDateString('en-CA', { day: 'numeric', month: 'short', year: 'numeric' })
const KINDS = { decision: 'Decided', start: 'In effect', approval: 'Approval recorded', end: 'Term ends' } as const
const sourceOf = (d: FspDate) => {
  const read = /^WHSE_.*read (\d{4}-\d{2}-\d{2})/.exec(d.source)?.[1]
  return read ? `the province’s map of plans, read ${day(read)}` : d.source
}

/** Where an amendment's dates, and any changes PGMaps worked out, came from, behind an (i). */
const Dates = ({ of, dates, compared }: { of: string; dates: readonly FspDate[]; compared?: boolean }) => (
  <InfoTip label={'Dates of ' + of}>
    <span className="block space-y-1">
      {dates.map((d) => (
        <span key={d.kind} className="block">
          <span className="font-medium">
            {KINDS[d.kind]} {day(d.value)}
          </span>
          <br />
          From {sourceOf(d)}
        </span>
      ))}
      {compared && (
        <span className="block">
          <span className="font-medium">Changes</span>
          <br />
          The approval letter gives them in general terms. PGMaps found the details by comparing the two published
          editions.
        </span>
      )}
    </span>
  </InfoTip>
)

/** What changed, each line with its page of the published plan. */
const Changes = ({ text, changes }: { text: FspText; changes: readonly FspChange[] }) => (
  <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-muted-foreground marker:text-muted-foreground/60">
    {changes.map((c) => (
      <li key={c.text}>
        {c.text}{' '}
        <a
          className="whitespace-nowrap text-xs underline"
          href={fspPageUrl(fspChangeDocument(text, c)!, c.page)}
          target="_blank"
          rel="noreferrer"
          title={`“${c.quote}”`}
          aria-label={`${c.text} Page ${c.page} of the plan`}
        >
          p. {c.page}
        </a>
      </li>
    ))}
  </ul>
)

/** What each amendment of a plan changed and when it took effect, the newest first. */
export function AmendmentTimeline({
  text,
  current,
  shown,
}: {
  text: FspText
  /** The amendment in force over the block. */
  current?: string
  /** The amendment the other parts of the window read. */
  shown?: number
}) {
  const { ends, entries } = useMemo(() => amendmentTimeline(text, current), [text, current])
  const [open, setOpen] = useState<readonly number[]>([])
  const one = (r: FspRevision) => {
    const name = r.amendment === 0 && !r.label ? 'Original plan' : fspRevisionName(r).replace(/ \(.*\)$/, ''),
      from = effectOf(r),
      inForce = String(r.amendment) === current && !r.label
    return (
      <Entry key={r.amendment} filled={inForce}>
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h4 className="font-medium">{name}</h4>
          <span className="text-xs text-muted-foreground">
            {from ? day(from) : 'No date on record'}
            {r.dates.length > 0 && (
              <Dates
                of={name}
                dates={r.dates.filter((d) => d.kind !== 'end')}
                compared={r.changes?.some((c) => c.compared)}
              />
            )}
          </span>
          {inForce && <Badge tone="success">In force</Badge>}
          {r.amendment === shown && !inForce && <Badge tone="neutral">Shown here</Badge>}
        </div>
        {r.changes?.length ? (
          <Changes text={text} changes={r.changes} />
        ) : (
          <p className="text-muted-foreground">PGMaps does not have what it changed.</p>
        )}
      </Entry>
    )
  }
  return (
    <ol aria-label="Amendments, newest first" className="pt-3">
      {ends && (
        <Entry hollow>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <h4 className="font-medium">Term ends</h4>
            <span className="text-xs text-muted-foreground">
              {day(ends.value)}
              <Dates of="the term" dates={[ends]} />
            </span>
          </div>
        </Entry>
      )}
      {entries.map((run) => {
        const [newest] = run,
          oldest = run[run.length - 1]
        if (run.length === 1 || open.includes(newest.amendment)) return run.map(one)
        return (
          <Entry key={newest.amendment} hollow>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <h4 className="font-medium">
                {run.length} {entries.length > 1 && 'more '}amendments
              </h4>
              <span className="text-xs text-muted-foreground">
                {day(effectOf(oldest)!)} to {day(effectOf(newest)!)}
              </span>
            </div>
            <p className="text-muted-foreground">
              PGMaps has only their dates.{' '}
              <button type="button" className="underline" onClick={() => setOpen([...open, newest.amendment])}>
                Show them
              </button>
            </p>
          </Entry>
        )
      })}
    </ol>
  )
}

/** One point on the line. */
const Entry = ({ filled, hollow, children }: { filled?: boolean; hollow?: boolean; children: React.ReactNode }) => (
  <li className="relative pb-4 pl-5 last:pb-1 [&:last-child>span:first-child]:hidden">
    <span aria-hidden className="absolute bottom-[-0.375rem] left-1 top-1.5 w-px bg-border" />
    <span
      aria-hidden
      className={cn(
        'absolute left-0 top-1.5 size-[9px] rounded-full border-2 border-muted-foreground bg-card',
        filled && 'border-success bg-success',
        !filled && !hollow && 'bg-muted-foreground',
      )}
    />
    {children}
  </li>
)
