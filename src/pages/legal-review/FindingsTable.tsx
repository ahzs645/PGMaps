import { REVIEW_SCOPES } from '@/lib/legal/review/scopes'
import { cn } from '@/lib/utils'
import { CASE_COLOURS, CASE_STANDING_WORDS } from './colors'
import type { CaseSummary } from './reviewFile'
import { caseStanding } from './standing'

/** Every case's rule counts in one table; a row chooses the case. */
export function FindingsTable({
  summaries,
  selected,
  onSelect,
}: {
  summaries: CaseSummary[]
  selected: string | null
  onSelect: (id: string) => void
}) {
  if (!summaries.length)
    return (
      <p className="p-3 text-xs text-muted-foreground">No cases yet. Add a block, crossing, view or road in Cases.</p>
    )
  return (
    <div className="min-h-0 overflow-auto p-2" data-testid="legal-review-findings">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-b border-border text-left text-muted-foreground">
            <th className="py-1 pr-2 font-medium">Case</th>
            <th className="py-1 pr-2 font-medium">Scope</th>
            <th className="py-1 pr-2 font-medium">Date</th>
            <th className="py-1 pr-2 text-right font-medium">Raised</th>
            <th className="py-1 pr-2 text-right font-medium">Open</th>
            <th className="py-1 pr-2 text-right font-medium">Settled</th>
            <th className="py-1 text-right font-medium">Not assessed</th>
          </tr>
        </thead>
        <tbody>
          {summaries.map((s) => {
            const standing = caseStanding(s)
            return (
              <tr
                key={s.id}
                className={cn(
                  'cursor-pointer border-b border-border/60 hover:bg-muted/50',
                  s.id === selected && 'bg-muted',
                )}
                aria-selected={s.id === selected}
                onClick={() => onSelect(s.id)}
                data-case={s.id}
              >
                <td className="py-1 pr-2">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="inline-block size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: CASE_COLOURS[standing] }}
                    />
                    <span className="font-medium">{s.name}</span>
                    <span className="sr-only">{CASE_STANDING_WORDS[standing]}</span>
                  </span>
                  {s.error && <span className="block text-danger">{s.error}</span>}
                </td>
                <td className="py-1 pr-2">{REVIEW_SCOPES[s.scope].label}</td>
                <td className="py-1 pr-2 tabular-nums">{s.date}</td>
                <td className="py-1 pr-2 text-right tabular-nums">{s.raised}</td>
                <td className="py-1 pr-2 text-right tabular-nums">{s.open}</td>
                <td className="py-1 pr-2 text-right tabular-nums">{s.settled}</td>
                <td className="py-1 text-right tabular-nums">{s.notAssessed}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="mt-2 text-2xs text-muted-foreground">
        Rule counts across each case&apos;s releases. Raised means a rule asks for review, never that the case fails;
        settled means not triggered or not applying on the answers given.
      </p>
    </div>
  )
}
