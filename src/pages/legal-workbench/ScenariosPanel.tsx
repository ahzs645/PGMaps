import { Link } from 'react-router-dom'
import { REVIEW_SCOPES } from '@/lib/legal/review/scopes'
import {
  EXPECT_WORDS,
  SCENARIO_KINDS,
  SCENARIOS,
  scenarioDates,
  type LegalScenario,
  type ScenarioKind,
} from '@/lib/legal/scenarios/scenarios'
import { Pill, STATUS_TONE, longDate } from './parts'

/** The legal review tool's address that opens a scenario as a case. */
export const reviewToolLink = (id: string) => `/dev/forestry/legal-review?scenario=${encodeURIComponent(id)}`

export interface ScenariosPanelProps {
  active?: string
  onLoad: (s: LegalScenario, date?: string) => void
}

/** Example cases shared with the legal review tool, grouped by where they come from. */
export function ScenariosPanel({ active, onLoad }: ScenariosPanelProps) {
  const kinds = Object.keys(SCENARIO_KINDS) as ScenarioKind[]
  return (
    <div className="lw-panel" data-testid="lw-scenarios">
      <section className="lw-section">
        <h2>Example scenarios</h2>
        <p className="lw-muted">
          Cases to load and read, here or in the legal review tool. Both read the same list, so a scenario gives the
          same answers, releases and findings in either. Every answer is the scenario’s and is marked as such; a
          scenario decides nothing. Each lists what to look for, and a test holds every one of those lines to the
          evaluator.
        </p>
      </section>
      {kinds.map((kind) => (
        <section key={kind} className="lw-section" aria-labelledby={`lw-kind-${kind}`}>
          <div>
            <h3 id={`lw-kind-${kind}`}>{SCENARIO_KINDS[kind].label}</h3>
            <p className="lw-muted lw-small">{SCENARIO_KINDS[kind].description}</p>
          </div>
          <div className="lw-scenarios">
            {SCENARIOS.filter((s) => s.kind === kind).map((s) => (
              <ScenarioCard key={s.id} scenario={s} active={s.id === active} onLoad={onLoad} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

export function ScenarioCard({
  scenario: s,
  active,
  onLoad,
  compact,
}: {
  scenario: LegalScenario
  active?: boolean
  onLoad: (s: LegalScenario, date?: string) => void
  compact?: boolean
}) {
  const dates = scenarioDates(s)
  return (
    <article className={`lw-scenario${active ? ' active' : ''}`} data-scenario={s.id}>
      <div className="lw-btns" style={{ gap: 4 }}>
        <Pill tone={s.kind === 'backtest' ? 'gap' : s.kind === 'dates' ? 'screen' : 'rule'}>
          {SCENARIO_KINDS[s.kind].label}
        </Pill>
        <Pill tone="accent">{REVIEW_SCOPES[s.scope].label}</Pill>
        <Pill>{longDate(s.date)}</Pill>
        {active && <Pill tone="gap">Loaded</Pill>}
      </div>
      <h3>{s.title}</h3>
      <p>{s.summary}</p>
      {!compact && (
        <>
          <div className="lw-small" style={{ fontWeight: 600 }}>
            What to look for
          </div>
          <ul className="lw-look">
            {s.expect.map((e) => (
              <li key={`${e.date}:${e.instrument}:${e.rule}`}>
                <Pill tone={STATUS_TONE[e.status]}>{EXPECT_WORDS[e.status]}</Pill>
                <span>
                  {e.note}{' '}
                  <span className="lw-muted lw-mono">
                    {e.instrument} {e.rule}
                    {dates.length > 1 ? ` · ${e.date}` : ''}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <p className="lw-muted lw-small">
            {s.provenance}
            {s.link && (
              <>
                {' '}
                <a href={s.link.url} target="_blank" rel="noopener noreferrer">
                  {s.link.label} ↗
                </a>
              </>
            )}
          </p>
        </>
      )}
      <div className="lw-btns">
        <button
          type="button"
          className="lw-btn primary"
          onClick={() => onLoad(s)}
          aria-label={`Load ${s.title} in the workbench`}
        >
          Load in the workbench
        </button>
        <Link className="lw-btn" to={reviewToolLink(s.id)} aria-label={`Open ${s.title} in the legal review tool`}>
          Open in legal review ↗
        </Link>
      </div>
      {dates.length > 1 && (
        <div className="lw-chiprow" role="group" aria-label={`Load ${s.title} on`}>
          {dates.map((d) => (
            <button key={d.date} type="button" className="lw-tab" onClick={() => onLoad(s, d.date)}>
              {d.label} · {d.date}
            </button>
          ))}
        </div>
      )}
    </article>
  )
}
