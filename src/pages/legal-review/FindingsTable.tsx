import { InfoTip } from '@/components/ui/info-tip'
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
      <table className="lw-table">
        <thead>
          <tr>
            <th>Case</th>
            {COLUMNS.map((c) => (
              <th key={c.key} className="n" title={c.title}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <i className="lw-sw" style={{ background: c.colour, margin: 0 }} />
                  {c.label}
                </span>
              </th>
            ))}
            <th>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                Share
                <InfoTip label="About these counts">
                  Rules counted across each case’s releases. Raised means a rule asks for review, never that the case
                  fails. Open rules wait on an answer. Settled means not triggered or not applying on the answers given.
                  Not assessed means the release in use does not cover the case’s date.
                </InfoTip>
              </span>
            </th>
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
                    <b>{s.name}</b>
                    <span className="sr-only">{CASE_STANDING_WORDS[standing]}</span>
                  </span>
                  <div className="note">
                    {REVIEW_SCOPES[s.scope].label} · <span className="lw-mono">{s.date}</span>
                  </div>
                  {s.error && <div className="note">{s.error}</div>}
                </td>
                {COLUMNS.map((c) => (
                  <td key={c.key} className="n">
                    {s[c.key]}
                  </td>
                ))}
                <td style={{ minWidth: 90 }}>
                  <ShareBar s={s} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
