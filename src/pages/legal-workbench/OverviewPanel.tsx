import { useMemo } from 'react'
import type { Pack } from '../../../packages/legal-rules/src/contract'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { REVIEW_SCOPES, scopeInstruments, type ReviewScopeId } from '@/lib/legal/review/scopes'
import { SCENARIOS, scenarioById, type LegalScenario } from '@/lib/legal/scenarios/scenarios'
import { sourceCounts, useCoverage } from './coverageData'
import { instrumentRows, libraryTotals, timelineSpan } from './packageIndex'
import { Pill, Timeline, TimelineAxis, longDate } from './parts'
import { ScenarioCard } from './ScenariosPanel'

const fmt = new Intl.NumberFormat('en-CA')
const FEATURED = ['dry-creek', 'backtest-replay', 'omineca-block']

export interface OverviewPanelProps {
  library: readonly Pack[]
  date: string
  activeScenario?: string
  onLoad: (s: LegalScenario, date?: string) => void
  onShow: (tab: 'scenarios' | 'packages' | 'coverage' | 'review') => void
}

/** The short answers, every package at a glance, and the scenarios to start from. */
export function OverviewPanel({ library, date, activeScenario, onLoad, onShow }: OverviewPanelProps) {
  const rows = useMemo(() => instrumentRows(library), [library])
  const span = useMemo(() => timelineSpan(rows), [rows])
  const totals = libraryTotals(rows)
  const coverage = useCoverage()
  const law = useMemo(() => {
    if (!coverage) return null
    const all = coverage.reviews.map((r) => sourceCounts(coverage, r))
    const sum = (k: 'sections' | 'rule' | 'screen' | 'gap' | 'high') => all.reduce((n, c) => n + c[k], 0)
    return {
      sources: all.length,
      sections: sum('sections'),
      rule: sum('rule'),
      screen: sum('screen'),
      gap: sum('gap'),
      high: sum('high'),
    }
  }, [coverage])
  const fppr = rows.find((r) => r.id === 'bc.fppr')
  const scopeLine = (Object.keys(REVIEW_SCOPES) as ReviewScopeId[])
    .map((s) => `${REVIEW_SCOPES[s].label.toLowerCase()} ${scopeInstruments(s).length}`)
    .join(', ')
  const kinds = {
    backtest: SCENARIOS.filter((s) => s.kind === 'backtest').length,
    dates: SCENARIOS.filter((s) => s.kind === 'dates').length,
    example: SCENARIOS.filter((s) => s.kind === 'example').length,
  }
  return (
    <div className="lw-panel" data-testid="lw-overview">
      <section className="lw-section" aria-labelledby="lw-ans">
        <h2 id="lw-ans">Short answers</h2>
        <div className="lw-answers">
          <div className="lw-card">
            <div className="q">What can a case be reviewed against?</div>
            <div className="a">
              {totals.instruments} instruments, in {totals.releases} releases.
            </div>
            <p>
              Instruments by scope: {scopeLine}. Each case takes, for every instrument, the release whose window holds
              its date.
            </p>
          </div>
          <div className="lw-card">
            <div className="q">Which dates can be reviewed?</div>
            <div className="a">
              {fppr ? `The FPPR from ${longDate(fppr.from)}.` : `${totals.dated} dated releases.`}
            </div>
            <p>
              {totals.dated} dated releases read the law as it stood, built from whole past consolidations. A date no
              release holds reads <i>not assessed</i>, never <i>not applying</i>.
            </p>
          </div>
          <div className="lw-card">
            <div className="q">How many rules?</div>
            <div className="a">
              {fmt.format(totals.rules)} rules and {totals.exceptions} exceptions.
            </div>
            <p>
              Counted on each instrument’s current release, with {fmt.format(totals.facts)} questions behind them. Every
              rule cites its provision and quotes the words it rests on; every exception is cited on its own and holds
              by law or needs a decision.
            </p>
          </div>
          <div className="lw-card">
            <div className="q">How much of the law is covered?</div>
            {law ? (
              <>
                <div className="a">
                  {fmt.format(law.rule)} sections drive a rule; {law.gap} are open gaps.
                </div>
                <p>
                  Of {fmt.format(law.sections)} sections and provisions in {law.sources} sources, {law.rule} drive a
                  rule, {law.screen} are reached by a map screen only, and {law.gap} about a block are not covered yet
                  {law.high ? ` (${law.high} of them high priority)` : ''}.{' '}
                  <button type="button" className="lw-linkbtn" onClick={() => onShow('coverage')}>
                    Open the coverage map
                  </button>
                </p>
              </>
            ) : (
              <p className="lw-muted">Reading the section-by-section review…</p>
            )}
          </div>
          <div className="lw-card">
            <div className="q">Can I try it without a block?</div>
            <div className="a">Yes: {SCENARIOS.length} example scenarios.</div>
            <p>
              {kinds.backtest} from the dated back-test’s public cases, {kinds.dates} date check
              {kinds.dates === 1 ? '' : 's'} and {kinds.example} worked examples. Each loads here or in the legal review
              tool.{' '}
              <button type="button" className="lw-linkbtn" onClick={() => onShow('scenarios')}>
                See every scenario
              </button>
            </p>
          </div>
          <div className="lw-card">
            <div className="q">Does a finding decide anything?</div>
            <div className="a">No. Every finding is advisory.</div>
            <p>
              A rule raised for review names what to confirm. A claimed exception stays a claim beside the finding, and
              an instrument’s choice says nothing about whether it applies: each release asks that first.
            </p>
          </div>
        </div>
      </section>

      <section className="lw-section" aria-labelledby="lw-try">
        <h2 id="lw-try">Start from a scenario</h2>
        <div className="lw-scenarios">
          {FEATURED.map((id) => scenarioById(id))
            .filter((s): s is LegalScenario => !!s)
            .map((s) => (
              <ScenarioCard key={s.id} scenario={s} active={s.id === activeScenario} onLoad={onLoad} compact />
            ))}
        </div>
      </section>

      <section className="lw-section" aria-labelledby="lw-pkg">
        <h2 id="lw-pkg">Package by package</h2>
        <p className="lw-muted">
          The current release of each instrument, and the windows of every release along one axis. The orange line is
          the case’s date ({longDate(date)}).
        </p>
        <TableFrame>
          <EngineeringTable variant="text" data-testid="lw-package-table">
            <thead>
              <tr>
                <ColumnHeader label="Package" />
                <ColumnHeader label="Scope" />
                <ColumnHeader label="Rules" className="w-16 text-right" />
                <ColumnHeader label="Exc." className="w-16 text-right" />
                <ColumnHeader label="Rel." className="w-16 text-right" />
                <ColumnHeader label="Release windows" style={{ minWidth: 220 }} />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="cursor-pointer" onClick={() => onShow('packages')}>
                  <td>
                    <b>{r.title}</b>
                    <div className="lw-mono mt-0.5 text-muted-foreground">{r.id}</div>
                  </td>
                  <td>
                    <span className="lw-btns" style={{ gap: 3 }}>
                      {r.scopes.length ? (
                        r.scopes.map((s) => (
                          <Pill key={s} tone="accent">
                            {REVIEW_SCOPES[s].label}
                          </Pill>
                        ))
                      ) : (
                        <Pill tone="gap">Installed</Pill>
                      )}
                    </span>
                  </td>
                  <td className="text-right tabular-nums">{r.rules}</td>
                  <td className="text-right tabular-nums">{r.exceptions}</td>
                  <td className="text-right tabular-nums">{r.releases.length}</td>
                  <td>
                    <Timeline span={span} releases={r.releases} marker={date} label={`${r.title}: release windows`} />
                  </td>
                </tr>
              ))}
              <tr>
                <td colSpan={5} />
                <td>
                  <TimelineAxis span={span} />
                </td>
              </tr>
            </tbody>
          </EngineeringTable>
        </TableFrame>
      </section>

      <section className="lw-section" aria-labelledby="lw-how">
        <h2 id="lw-how">How a review runs</h2>
        <ol className="lw-steps">
          <li>
            <b>Choose what is reviewed and its date.</b> A block, a crossing, a view, a road or the landscape: the scope
            picks the instruments, and the date picks each instrument’s release.
          </li>
          <li>
            <b>Answer the questions the rules ask.</b> A settled rule asks nothing; an open one asks the first unknown
            of each alternative. A tool’s measurement reaches a rule only through a release’s spatial binding.
          </li>
          <li>
            <b>Read each finding with its law.</b> Every finding names its provision, opens the section with the quoted
            words marked, and draws the route through its rule.
          </li>
          <li>
            <b>Rely on an exception, if one holds.</b> The claim, its rationale, evidence and any decision are kept with
            the case; the finding stays raised.
          </li>
          <li>
            <b>Export a reproducible record.</b> The assessment carries every release it read, so it reopens here and
            recalculates the same findings.
          </li>
        </ol>
        <div className="lw-btns">
          <button type="button" className="lw-btn primary" onClick={() => onShow('review')}>
            Review a case
          </button>
          <button type="button" className="lw-btn" onClick={() => onShow('packages')}>
            Browse the packages
          </button>
        </div>
      </section>
    </div>
  )
}
