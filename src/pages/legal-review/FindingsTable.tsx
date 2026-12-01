import { REVIEW_SCOPES } from '@/lib/legal/review/scopes'
import { CASE_COLOURS, CASE_STANDING_WORDS } from './colors'
import type { CaseSummary } from './reviewFile'
import { caseStanding } from './standing'

/** A case's rules as one bar: raised, waiting, settled, not assessed. */
function ShareBar({ s }: { s: CaseSummary }) {
  const total = s.raised + s.open + s.settled + s.notAssessed
  if (!total) return null
  const seg = (n: number, colour: string) =>
    n ? <i style={{ width: `${((100 * n) / total).toFixed(2)}%`, background: colour }} /> : null
  return (
    <div
      className="lw-bar"
      title={`${s.raised} raised, ${s.open} waiting, ${s.settled} settled, ${s.notAssessed} not assessed`}
    >
      {seg(s.raised, CASE_COLOURS.raised)}
      {seg(s.open, CASE_COLOURS.open)}
      {seg(s.settled, CASE_COLOURS.settled)}
      {seg(s.notAssessed, 'var(--lw-other)')}
    </div>
  )
}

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
      <div className="lw lw-pane min-h-0 flex-1 p-3">
        <p className="lw-muted lw-small">
          No cases yet. Add a block, crossing, view or road in Cases, or an example scenario.
        </p>
      </div>
    )
  return (
    <div className="lw lw-pane min-h-0 flex-1 overflow-auto p-2" data-testid="legal-review-findings">
      <div className="lw-legend lw-small" style={{ padding: '2px 10px 8px' }}>
        <span>
          <i className="lw-sw gap" />
          Raised for review
        </span>
        <span>
          <i className="lw-sw screen" />
          Waiting on an answer
        </span>
        <span>
          <i className="lw-sw rule" />
          Settled
        </span>
        <span>
          <i className="lw-sw other" />
          Not assessed on its date
        </span>
      </div>
      <table className="lw-table">
        <thead>
          <tr>
            <th>Case</th>
            <th className="n">Raised</th>
            <th className="n">Open</th>
            <th className="n">Settled</th>
            <th className="n">Not assessed</th>
            <th>Share</th>
          </tr>
        </thead>
        <tbody>
          {summaries.map((s) => {
            const standing = caseStanding(s)
            return (
              <tr
                key={s.id}
                className="clickable"
                style={s.id === selected ? { background: 'var(--lw-accent-soft)' } : undefined}
                aria-selected={s.id === selected}
                onClick={() => onSelect(s.id)}
                data-case={s.id}
              >
                <td style={{ minWidth: 190 }}>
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
                    <b>{s.name}</b>
                    <span className="sr-only">{CASE_STANDING_WORDS[standing]}</span>
                  </span>
                  <div className="note">
                    {REVIEW_SCOPES[s.scope].label} · <span className="lw-mono">{s.date}</span>
                  </div>
                  {s.error && <div className="note">{s.error}</div>}
                </td>
                <td className="n">{s.raised}</td>
                <td className="n">{s.open}</td>
                <td className="n">{s.settled}</td>
                <td className="n">{s.notAssessed}</td>
                <td style={{ minWidth: 120 }}>
                  <ShareBar s={s} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="lw-fine" style={{ marginTop: 8 }}>
        Rule counts across each case&apos;s releases. Raised means a rule asks for review, never that the case fails;
        settled means not triggered or not applying on the answers given.
      </p>
    </div>
  )
}
