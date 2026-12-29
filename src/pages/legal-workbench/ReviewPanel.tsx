import { useState, type ChangeEvent } from 'react'
import RuleFlow from '@/components/legal/RuleFlow'
import { StyledSelect } from '@/components/ui/form-field'
import { statusLabels } from '../../../packages/legal-rules/engine/explain'
import type { assess } from '../../../packages/legal-rules/engine/evaluate'
import { releaseKey, type Fact, type FactSet, type Pack, type Scalar } from '../../../packages/legal-rules/src/contract'
import { dateStanding, releaseWindow } from '../../../packages/legal-rules/src/releaseWindow'
import { REVIEW_SCOPES } from '@/lib/legal/review/scopes'
import { STANDING_WORDS } from '@/lib/legal/review/wording'
import { EXPECT_WORDS, scenarioDates, type LegalScenario } from '@/lib/legal/scenarios/scenarios'
import { Pill, STATUS_TONE, longDate } from './parts'
import { reviewToolLink } from './ScenariosPanel'
import { Link } from 'react-router-dom'

type Assessment = ReturnType<typeof assess>
type Finding = Assessment['releases'][number]['findings'][number]

function FactField({ fact, value, onChange }: { fact: Fact; value?: Scalar; onChange: (value?: Scalar) => void }) {
  const label = fact.label + (fact.unit ? ' (' + fact.unit + ')' : '')
  if (fact.type === 'boolean' || fact.type === 'choice') {
    const options = fact.type === 'boolean' ? ['true', 'false'] : fact.choices!
    return (
      <div className="lw-field">
        <span>{label}</span>
        <StyledSelect
          aria-label={label}
          value={value === undefined ? '' : String(value)}
          onValueChange={(v) => onChange(v === '' ? undefined : fact.type === 'boolean' ? v === 'true' : v)}
          options={[
            { value: '', label: 'Unknown' },
            ...options.map((o) => ({
              value: o,
              label: fact.type === 'boolean' ? (o === 'true' ? 'Yes' : 'No') : o,
            })),
          ]}
        />
      </div>
    )
  }
  return (
    <label className="lw-field">
      <span>{label}</span>
      <input
        className="lw-input"
        type={fact.type === 'number' ? 'number' : 'text'}
        value={String(value ?? '')}
        step="any"
        min={fact.min}
        max={fact.max}
        onChange={(e) =>
          onChange(e.target.value === '' ? undefined : fact.type === 'number' ? e.target.valueAsNumber : e.target.value)
        }
      />
    </label>
  )
}

/** How many of a release's findings stand each way, as the review counts them. */
function tally(findings: readonly Finding[]) {
  const n = (s: Finding['status']) => findings.filter((f) => f.status === s).length
  return {
    raised: n('review_required'),
    open: n('missing_evidence'),
    settled: n('condition_not_triggered') + n('outside_scope'),
    outside: n('outside_source_window'),
  }
}

export interface ReviewPanelProps {
  packs: Pack[]
  inputs: FactSet[]
  date: string
  report?: Assessment
  problem: string
  scenario?: LegalScenario
  onDate: (date: string) => void
  onReplay: (date: string) => void
  onEdit: (pack: Pack, id: string, value?: Scalar | null, evidence?: string) => void
  onOpenFile: (e: ChangeEvent<HTMLInputElement>) => void
  onNew: () => void
  onExport: () => void
  onExportFindings: () => void
  onShowPackages: () => void
}

/** One case: its date, its answers per release, and every finding traced to its provision. */
export function ReviewPanel({
  packs,
  inputs,
  date,
  report,
  problem,
  scenario,
  onDate,
  onReplay,
  onEdit,
  onOpenFile,
  onNew,
  onExport,
  onExportFindings,
  onShowPackages,
}: ReviewPanelProps) {
  const [show, setShow] = useState<'open' | 'all'>('open')
  const totals = report
    ? report.releases.reduce(
        (t, r) => {
          const c = tally(r.findings)
          return {
            raised: t.raised + c.raised,
            open: t.open + c.open,
            settled: t.settled + c.settled,
            outside: t.outside + c.outside,
          }
        },
        { raised: 0, open: 0, settled: 0, outside: 0 },
      )
    : undefined
  return (
    <div className="lw-review">
      <section className="lw-section" aria-labelledby="lw-case-h">
        <div className="lw-maphead">
          <h2 id="lw-case-h">The case</h2>
          <button type="button" className="lw-btn" onClick={onNew}>
            New assessment
          </button>
        </div>
        {scenario && (
          <div className="lw-banner" data-testid="lw-scenario-banner">
            <div className="lw-btns" style={{ gap: 4 }}>
              <Pill tone="accent">Scenario</Pill>
              <Pill>{REVIEW_SCOPES[scenario.scope].label}</Pill>
            </div>
            <b>{scenario.title}</b>
            <p className="lw-small">{scenario.provenance}</p>
            {scenarioDates(scenario).length > 1 && (
              <div className="lw-chiprow" role="group" aria-label="Review on">
                {scenarioDates(scenario).map((d) => (
                  <button
                    key={d.date}
                    type="button"
                    className="lw-tab"
                    aria-pressed={d.date === date}
                    aria-selected={d.date === date}
                    onClick={() => onReplay(d.date)}
                  >
                    {d.label} · {d.date}
                  </button>
                ))}
              </div>
            )}
            <ul className="lw-look">
              {scenario.expect
                .filter((e) => e.date === date)
                .map((e) => (
                  <li key={`${e.instrument}:${e.rule}`}>
                    <Pill tone={STATUS_TONE[e.status]}>{EXPECT_WORDS[e.status]}</Pill>
                    <span className="lw-small">{e.note}</span>
                  </li>
                ))}
            </ul>
            <div className="lw-btns">
              <Link className="lw-btn small" to={reviewToolLink(scenario.id)}>
                Open it in the legal review tool ↗
              </Link>
            </div>
          </div>
        )}
        <div className="lw-grid2">
          <label className="lw-field">
            <span>Legal assessment date</span>
            <input className="lw-input" type="date" value={date} onChange={(e) => onDate(e.target.value)} />
          </label>
          <label className="lw-field">
            <span>Open facts or assessment</span>
            <input
              className="lw-file"
              type="file"
              accept=".json"
              aria-label="Open facts or assessment"
              onChange={onOpenFile}
            />
            <small>A fact set, a patch assessment with legal facts, or a saved workbench assessment.</small>
          </label>
        </div>
        {!packs.length && (
          <p className="lw-muted">
            No release is chosen. Load a scenario or{' '}
            <button type="button" className="lw-linkbtn" onClick={onShowPackages}>
              tick releases in Packages
            </button>
            .
          </p>
        )}
        <div className="lw-facts">
          {packs.map((p) => {
            const set = inputs.find((s) => s.pack === p.id)
            const answered = set?.facts.length ?? 0
            return (
              <details key={releaseKey(p)} className="lw-details" open={answered > 0 || packs.length < 4}>
                <summary>
                  <span>{p.title} · case facts</span>
                  <Pill>{p.version}</Pill>
                  <span className="lw-muted lw-small">
                    {answered} of {p.facts.length} answered
                  </span>
                </summary>
                <div className="lw-grid2">
                  {p.facts.map((f) => {
                    const input = set?.facts.find((x) => x.id === f.id)
                    return (
                      <div key={f.id} style={{ display: 'grid', gap: 4 }}>
                        <FactField
                          fact={f}
                          value={input?.value ?? undefined}
                          onChange={(value) => onEdit(p, f.id, value)}
                        />
                        {input && (
                          <label className="lw-field">
                            <span>Evidence for {f.label}</span>
                            <input
                              className="lw-input"
                              defaultValue={input.evidence}
                              key={input.evidence}
                              onBlur={(e) => onEdit(p, f.id, input.value, e.target.value)}
                            />
                          </label>
                        )}
                      </div>
                    )
                  })}
                </div>
              </details>
            )
          })}
        </div>
        {problem && (
          <p role="alert" className="lw-alert">
            {problem}
          </p>
        )}
      </section>

      <section className="lw-section" aria-labelledby="lw-find-h">
        <div className="lw-maphead">
          <h2 id="lw-find-h">Findings</h2>
          <div className="lw-chiprow" role="group" aria-label="Show findings">
            <button
              type="button"
              className="lw-tab"
              aria-pressed={show === 'open'}
              aria-selected={show === 'open'}
              onClick={() => setShow('open')}
            >
              Raised and waiting
            </button>
            <button
              type="button"
              className="lw-tab"
              aria-pressed={show === 'all'}
              aria-selected={show === 'all'}
              onClick={() => setShow('all')}
            >
              Every rule
            </button>
          </div>
        </div>
        {totals && (
          <div className="lw-btns" style={{ gap: 6 }} data-testid="lw-totals">
            <Pill tone="gap">{totals.raised} raised for review</Pill>
            <Pill tone="screen">{totals.open} waiting on an answer</Pill>
            <Pill tone="rule">{totals.settled} settled</Pill>
            <Pill>
              {totals.outside} not assessed on {date}
            </Pill>
          </div>
        )}
        {report?.releases.map((release) => {
          const c = tally(release.findings)
          const w = releaseWindow(release.pack)
          const standing = dateStanding(release.pack, date)
          const rows = release.findings.filter(
            (f) => show === 'all' || f.status === 'review_required' || f.status === 'missing_evidence',
          )
          return (
            <section key={releaseKey(release.pack)} className="lw-release" data-release={releaseKey(release.pack)}>
              <div className="lw-release-head">
                <h3>{release.pack.title}</h3>
                <span className="lw-btns" style={{ gap: 4 }}>
                  <Pill>{release.pack.version}</Pill>
                  {c.raised > 0 && <Pill tone="gap">{c.raised} raised</Pill>}
                  {c.open > 0 && <Pill tone="screen">{c.open} waiting</Pill>}
                  {c.settled > 0 && <Pill tone="rule">{c.settled} settled</Pill>}
                </span>
              </div>
              {standing === 'assumed' && (
                <p className="lw-small">Last checked {longDate(w.through)}, assumed unchanged since.</p>
              )}
              {(standing === 'before' || standing === 'after') && (
                <p className="lw-alert lw-small">
                  Not assessed on {longDate(date)}: this release covers {w.from} to {w.through}. Its {c.outside} rules
                  are not assessed on this date, which is not the same as not applying.
                </p>
              )}
              {rows.map((row) => (
                <details key={row.rule} className={`lw-finding ${row.status}`}>
                  <summary>
                    <span>
                      {row.title} · {statusLabels[row.status]}
                    </span>
                    <span className="lw-muted lw-small lw-mono">{row.provision}</span>
                    {'exception' in row && row.exception && (
                      <Pill tone="accent">
                        {STANDING_WORDS[row.exception.standing]} · {row.exception.label}
                      </Pill>
                    )}
                  </summary>
                  <p className="lw-small">
                    <a href={row.source.url} target="_blank" rel="noopener noreferrer">
                      {row.source.title}, {row.provision}
                    </a>
                  </p>
                  <RuleFlow
                    pack={release.pack}
                    rule={release.pack.rules.find((r) => r.id === row.rule)!}
                    finding={row}
                    facts={release.facts}
                    date={date}
                    exportable
                  />
                  {'finding' in row && <p>{row.finding}</p>}
                  {'actions' in row &&
                    row.actions.map((a, i) => (
                      <p key={i} className="lw-small">
                        <b>{a.kind}</b> · {a.description}
                      </p>
                    ))}
                  {['scope' in row ? row.scope : undefined, 'condition' in row ? row.condition : undefined].map(
                    (stage, i) =>
                      stage?.trace.length ? (
                        <div key={i} style={{ marginTop: 8 }}>
                          <b className="lw-small">{i === 0 ? 'Scope' : 'Trigger'}</b>
                          {stage.trace.map((group, k) => (
                            <div key={k} className="lw-trace">
                              {stage.trace.length > 1 && <b>Alternative {k + 1}</b>}
                              {group.map((t, j) => (
                                <div key={j}>
                                  {release.pack.facts.find((f) => f.id === t.fact)?.label} · {t.operator}{' '}
                                  {JSON.stringify(t.expected)} · entered{' '}
                                  {t.actual === null ? 'unknown' : String(t.actual)} ·{' '}
                                  {t.result === null ? 'missing evidence' : t.result ? 'matched' : 'did not match'}
                                </div>
                              ))}
                            </div>
                          ))}
                        </div>
                      ) : null,
                  )}
                </details>
              ))}
              {(standing === 'checked' || standing === 'assumed') && !rows.length && (
                <p className="lw-muted lw-small">Nothing raised or waiting: every rule is settled on these answers.</p>
              )}
            </section>
          )
        })}
        <div className="lw-btns">
          <button type="button" className="lw-btn primary" disabled={!report || !packs.length} onClick={onExport}>
            Export reproducible assessment
          </button>
          <button type="button" className="lw-btn" disabled={!report || !packs.length} onClick={onExportFindings}>
            Download assessment findings
          </button>
        </div>
      </section>
    </div>
  )
}
