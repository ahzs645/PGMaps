import { useRef, useState, type KeyboardEvent } from 'react'
import { Button } from '@/components/ui/button'
import { EngineeringTable } from '@/components/ui/engineering-table'
import { InfoTip } from '@/components/ui/info-tip'
import { TableFrame } from '@/components/ui/table-frame'
import { CASE_COLOURS, CASE_STANDING_WORDS } from './colors'
import { caseScopeLabel, type CaseSummary } from './reviewFile'
import { caseStanding, recordStatus } from './standing'

/** A case's rules as one bar: raised, waiting, settled, not assessed. */
function ShareBar({ s }: { s: CaseSummary }) {
  const total = s.raised + s.open + s.settled + s.notAssessed
  if (!total) return null
  const seg = (n: number, colour: string) =>
    n ? <i style={{ width: `${((100 * n) / total).toFixed(2)}%`, background: colour }} /> : null
  return (
    <div
      className="lw-bar"
      // Narrower than the workbench's bar, so four counts and the bar fit a pane beside the map.
      style={{ minWidth: 72 }}
      title={`${s.raised} raised, ${s.open} waiting, ${s.settled} settled, ${s.notAssessed} not assessed`}
    >
      {seg(s.raised, CASE_COLOURS.raised)}
      {seg(s.open, CASE_COLOURS.open)}
      {seg(s.settled, CASE_COLOURS.settled)}
      {seg(s.notAssessed, 'var(--lw-other)')}
    </div>
  )
}

/** The four counts, each column headed by the colour its share of the bar is drawn in: the table's own legend. */
const COLUMNS = [
  { key: 'raised', label: 'Raised', colour: CASE_COLOURS.raised, title: 'Rules raised for review' },
  { key: 'open', label: 'Open', colour: CASE_COLOURS.open, title: 'Rules waiting on an answer' },
  { key: 'settled', label: 'Settled', colour: CASE_COLOURS.settled, title: 'Rules not triggered or not applying' },
  {
    key: 'notAssessed',
    label: 'Not assessed',
    colour: 'var(--lw-other)',
    title: 'Rules of a release that does not cover the case’s date',
  },
] as const

/**
 * Every case's rule counts in one table; a row chooses the case. The rows are one tab stop, moved between with the
 * arrow keys, Home and End: a click or Space chooses the case, Enter (or the chosen row's **Review**) opens its review.
 */
export function FindingsTable({
  summaries,
  selected,
  onSelect,
  onOpen,
}: {
  summaries: CaseSummary[]
  selected: string | null
  onSelect: (id: string) => void
  /** Opens the case's review (step 2). */
  onOpen: (id: string) => void
}) {
  const body = useRef<HTMLTableSectionElement>(null)
  // The row that takes the tab stop: the one last moved to, else the chosen case, else the first.
  const [focused, setFocused] = useState<string | null>(null)
  const withRules = summaries.some((s) => !s.pitPart)
  const withRecords = summaries.some((s) => s.pitPart)
  const ids = summaries.map((s) => s.id)
  const stop = [focused, selected].find((id) => id && ids.includes(id)) ?? ids[0]
  const onRowKey = (e: KeyboardEvent<HTMLTableRowElement>, id: string) => {
    // Keys pressed on the row's own button are the button's.
    if (e.target !== e.currentTarget) return
    const at = ids.indexOf(id)
    const move = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: ids.length - 1 }[e.key]
    if (move !== undefined) {
      e.preventDefault()
      const next = ids[Math.max(0, Math.min(ids.length - 1, move))]
      setFocused(next)
      body.current?.querySelector<HTMLElement>(`tr[data-case="${CSS.escape(next)}"]`)?.focus()
    } else if (e.key === ' ') {
      e.preventDefault()
      onSelect(id)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      onOpen(id)
    }
  }
  if (!summaries.length)
    return (
      <div className="lw lw-pane min-h-0 flex-1 p-3">
        <p className="lw-muted lw-small">
          No cases yet. Add a block, crossing, view or road in Cases, or an example scenario.
        </p>
      </div>
    )
  return (
    <div className="lw lw-pane flex min-h-0 flex-1 flex-col p-2" data-testid="legal-review-findings">
      <TableFrame fill label={withRecords ? 'Review status by case' : 'Rule counts by case'}>
        <EngineeringTable variant="text" selectedTone="primary">
          <thead>
            <tr>
              <th
                scope="col"
                className="border-y border-r border-border/70 bg-muted px-2 py-1 align-bottom font-medium leading-tight first:border-l"
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  Case
                  <InfoTip label="About these counts">
                    {withRecords && (
                      <p>Record requests count the documents still needed for each pit or access footprint.</p>
                    )}
                    {withRules && (
                      <p>
                        Raised rules call for review. Open rules wait on an answer. Settled rules have no trigger or
                        applicability on the answers given. Unassessed rules fall outside their release dates.
                      </p>
                    )}
                  </InfoTip>
                </span>
              </th>
              {withRules &&
                COLUMNS.map((c) => (
                  <th
                    key={c.key}
                    scope="col"
                    className="border-y border-r border-border/70 bg-muted px-2 py-1 align-bottom font-medium leading-tight w-16 text-right"
                    title={c.title}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <i className="lw-sw" style={{ background: c.colour, margin: 0 }} />
                      {c.label}
                    </span>
                  </th>
                ))}
              {withRecords && (
                <th scope="col" className="border-y border-r border-border/70 bg-muted px-2 py-1 text-left font-medium">
                  Record requests
                </th>
              )}
            </tr>
          </thead>
          <tbody ref={body}>
            {summaries.map((s) => {
              const standing = caseStanding(s)
              const chosen = s.id === selected
              return (
                <tr
                  key={s.id}
                  className="cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                  aria-selected={chosen}
                  tabIndex={s.id === stop ? 0 : -1}
                  onClick={() => onSelect(s.id)}
                  onFocus={(e) => e.target === e.currentTarget && setFocused(s.id)}
                  onKeyDown={(e) => onRowKey(e, s.id)}
                  data-case={s.id}
                >
                  <td style={{ minWidth: 160 }}>
                    <span style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                      <span
                        aria-hidden="true"
                        className="lw-sw"
                        style={{
                          backgroundColor: CASE_COLOURS[standing],
                          borderRadius: 9999,
                          width: 9,
                          height: 9,
                          flex: 'none',
                        }}
                      />
                      <b className="min-w-0 line-clamp-2" title={s.name}>
                        {s.name}
                      </b>
                      <span className="sr-only">{CASE_STANDING_WORDS[standing]}</span>
                      {chosen && (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="ml-auto shrink-0 self-center"
                          aria-label={`Review ${s.name}`}
                          data-testid="legal-review-findings-open"
                          onClick={(e) => {
                            e.stopPropagation()
                            onOpen(s.id)
                          }}
                        >
                          Review
                        </Button>
                      )}
                    </span>
                    <div className="mt-0.5 text-muted-foreground">
                      {caseScopeLabel(s)} · <span className="lw-mono">{s.date}</span>
                    </div>
                    {s.error && <div className="mt-0.5 text-muted-foreground">{s.error}</div>}
                    <div style={{ marginTop: 5 }}>
                      <ShareBar s={s} />
                    </div>
                  </td>
                  {withRules &&
                    (s.pitPart ? (
                      <td colSpan={COLUMNS.length} aria-label="Evidence review">
                        —
                      </td>
                    ) : (
                      COLUMNS.map((c) => (
                        <td key={c.key} className="text-right tabular-nums">
                          {s[c.key]}
                        </td>
                      ))
                    ))}
                  {withRecords && <td>{s.recordsNeeded === undefined ? '—' : recordStatus(s.recordsNeeded)}</td>}
                </tr>
              )
            })}
          </tbody>
        </EngineeringTable>
      </TableFrame>
    </div>
  )
}
