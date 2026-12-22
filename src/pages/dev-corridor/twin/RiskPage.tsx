import { useMemo, useState } from 'react'
import { ChevronRight, X } from 'lucide-react'
import { RiskMatrix } from '@pgmaps/geo-toolkit/ui/risk-matrix'
import { combinedExposure, riskScore, type RiskLevel } from '@pgmaps/geo-toolkit/calculations/watch'
import { Button } from '@/components/ui/button'
import { SearchInput } from '@/components/ui/map-panels'
import { StyledSelect } from '@/components/ui/styled-select'
import { TabBar } from '@/components/ui/tab-bar'
import { DataTable } from '@/components/ui/table-frame'
import { clock, conditionNames, levelColors, roles, type Role, onRecord } from './model'
import {
  Bars,
  chanceText,
  Dot,
  LevelBadge,
  likelihoodText,
  likelihoodNote,
  readingText,
  Section,
  Sources,
  Spark,
  OutlookChart,
  Drill,
} from './parts'
import { byRisk } from './Overview'
import { useTwin, type Decision } from './store'

const steps: Decision[] = ['open', 'acknowledged', 'acted', 'cleared']
const stateNames: Record<Decision | 'all' | 'needs', string> = {
  needs: 'Needs a decision',
  open: 'Not answered',
  acknowledged: 'Acknowledged',
  acted: 'Acted',
  dismissed: 'Dismissed',
  cleared: 'Cleared',
  all: 'All',
}
type Tab = keyof typeof stateNames

export function RiskPage() {
  const { twin, conditions, live, decisionOf, role, setRole } = useTwin()
  const [region, setRegion] = useState('All')
  const [tab, setTab] = useState<Tab>('needs')
  const [levels, setLevels] = useState<RiskLevel[]>(['high', 'medium', 'low'])
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<string | null>(null)
  const rows = useMemo(
    () =>
      conditions
        .map((condition) => {
          const site = twin.sites.find((item) => item.id === condition.site)!
          const item = live(condition, 0)
          return {
            ...item,
            site,
            id: condition.id,
            score: riskScore({ likelihood: item.likelihood, consequence: condition.consequence }),
          }
        })
        .sort(byRisk),
    [conditions, twin, live],
  )
  const inRegion = rows.filter((row) => region === 'All' || row.site.region === region)
  const matches = (row: (typeof rows)[number], which: Tab) => {
    const decision = decisionOf(row.id)
    return which === 'all' || (which === 'needs' ? decision === 'open' && row.level !== 'low' : decision === which)
  }
  const shown = inRegion.filter(
    (row) =>
      matches(row, tab) &&
      levels.includes(row.level) &&
      `${row.condition.name} ${conditionNames[row.condition.kind]} ${row.condition.place} ${row.site.name} ${row.site.region}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  )
  const active = (row: (typeof rows)[number]) => !['cleared', 'dismissed'].includes(decisionOf(row.id))
  const exposure = combinedExposure(
    inRegion.filter(active).map((row) => ({ likelihood: row.likelihood, consequence: row.condition.consequence })),
  )
  const byAsset = twin.assets
    .map((asset) => ({
      asset,
      score: combinedExposure(
        inRegion
          .filter((row) => row.condition.asset === asset.id && active(row))
          .map((row) => ({ likelihood: row.likelihood, consequence: row.condition.consequence })),
      ),
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
  const regions = ['All', ...new Set(twin.sites.map((site) => site.region))]
  return (
    <div className="tw-page">
      <header className="tw-pagehead">
        <div>
          <h1>Risk</h1>
          <p>
            {rows.filter((row) => row.level === 'high').length} high and{' '}
            {rows.filter((row) => row.level === 'medium').length} medium, each at its own replay's now
          </p>
        </div>
        <label className="tw-acting">
          Acting as
          <StyledSelect aria-label="Acting as" value={role} onValueChange={(value) => setRole(value as Role)}>
            {roles.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </StyledSelect>
        </label>
      </header>
      <TabBar
        label="Region"
        value={region}
        onChange={setRegion}
        options={regions.map((name) => ({ value: name, label: name === 'All' ? 'All regions' : name }))}
      />
      <div className="tw-risktop">
        <RiskMatrix
          items={inRegion.filter(active).map((row) => ({
            id: row.id,
            label: row.condition.name,
            detail: row.condition.place,
            level: row.level,
            likelihood: row.likelihood,
            consequence: row.condition.consequence,
            handled: decisionOf(row.id) !== 'open',
          }))}
          selectedId={chosen}
          onSelect={setChosen}
          colors={levelColors}
          height={330}
        />
        <div className="tw-exposure">
          <strong>{Math.round(exposure)}</strong>
          <span>{exposure > 80 ? 'High exposure' : exposure > 40 ? 'Medium exposure' : 'Low exposure'}</span>
          <ul>
            {byAsset.map(({ asset, score }) => (
              <li key={asset.id}>
                <span>{asset.name}</span>
                <b>{Math.round(score)}</b>
                <i>
                  <i style={{ width: `${score}%` }} />
                </i>
              </li>
            ))}
          </ul>
          <p>Likelihood times consequence, combined as separate chances. Consequence is set by hand.</p>
        </div>
      </div>
      <div className="tw-filters">
        <TabBar
          label="State"
          variant="underline"
          idPrefix="risk"
          value={tab}
          onChange={setTab}
          options={(Object.keys(stateNames) as Tab[]).map((value) => ({
            value,
            label: stateNames[value],
            badge: inRegion.filter((row) => matches(row, value)).length,
          }))}
        />
        <div className="tw-levels" role="group" aria-label="Risk levels">
          {(['high', 'medium', 'low'] as RiskLevel[]).map((level) => (
            <button
              key={level}
              type="button"
              aria-pressed={levels.includes(level)}
              onClick={() =>
                setLevels((old) => (old.includes(level) ? old.filter((item) => item !== level) : [...old, level]))
              }
            >
              <Dot level={level} /> {level[0].toUpperCase() + level.slice(1)}
            </button>
          ))}
        </div>
        <SearchInput
          icon
          aria-label="Filter conditions"
          placeholder="Filter"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onClear={() => setQuery('')}
        />
      </div>
      <div id={`risk-panel-${tab}`} role="tabpanel" aria-labelledby={`risk-tab-${tab}`}>
        <DataTable
          label="Conditions"
          rows={shown}
          rowKey={(row) => row.id}
          isSelected={(row) => row.id === chosen}
          empty="Nothing here with these filters."
          columns={[
            {
              key: 'condition',
              label: 'Condition',
              render: (row) => (
                <button type="button" className="tw-cell" onClick={() => setChosen(row.id)}>
                  <Dot level={row.level} />
                  <span>
                    <b>
                      {row.condition.name} <Drill condition={row.condition} />
                    </b>
                    <small>{row.condition.place}</small>
                  </span>
                </button>
              ),
            },
            { key: 'region', label: 'Region', value: (row) => row.site.region },
            {
              key: 'reading',
              label: 'Reading',
              render: (row) => (
                <span className="tw-row">
                  <Spark item={row} />
                  {readingText(row)}
                </span>
              ),
            },
            {
              key: 'likelihood',
              label: 'Likelihood',
              value: (row) =>
                onRecord(row.condition) ? chanceText(row) : `${chanceText(row)} ${likelihoodText(row).toLowerCase()}`,
            },
            { key: 'confidence', label: 'Confidence', render: (row) => <Bars value={row.condition.confidence} /> },
            { key: 'score', label: 'Score', value: (row) => Math.round(row.score) },
            { key: 'state', label: 'State', value: (row) => stateNames[decisionOf(row.id)] },
            {
              key: 'open',
              label: '',
              render: (row) => (
                <button
                  type="button"
                  className="tw-link"
                  aria-label={`Open ${row.condition.name}, ${row.condition.place}`}
                  onClick={() => setChosen(row.id)}
                >
                  Decide <ChevronRight size={12} />
                </button>
              ),
            },
          ]}
        />
      </div>
      {chosen && <RiskDrawer id={chosen} onClose={() => setChosen(null)} />}
    </div>
  )
}

function RiskDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { conditions, twin, live, decisionOf, decide, role, setRole, setDialog, go } = useTwin()
  const condition = conditions.find((item) => item.id === id)!
  const site = twin.sites.find((item) => item.id === condition.site)!
  const item = live(condition, 0)
  const decision = decisionOf(id)
  const at = decision === 'dismissed' ? -1 : steps.indexOf(decision)
  return (
    <aside className="tw-drawer tw-card" aria-label={condition.name}>
      <div className="tw-top">
        <LevelBadge level={item.level} />
        <button type="button" className="tw-link" aria-label="Close" onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <h2>{condition.name}</h2>
      <p className="tw-place">
        {condition.place}, {clock(site, 0, 'date')}
      </p>
      <ol className="tw-steps">
        {steps.map((step, i) => (
          <li key={step} className={i <= at ? 'is-on' : ''} aria-current={i === at ? 'step' : undefined}>
            {stateNames[step]}
          </li>
        ))}
        {decision === 'dismissed' && <li className="is-on">Dismissed</li>}
      </ol>
      <TabBar
        label="Recommendation for"
        idPrefix="role"
        stretch
        value={role}
        onChange={setRole}
        options={roles.map((name) => ({ value: name, label: name }))}
      />
      <p role="tabpanel" id={`role-panel-${role}`}>
        {condition.recommendation[role]}
      </p>
      <footer className="tw-foot">
        <Button size="xs" onClick={() => setDialog({ kind: 'mission', condition: id })}>
          New mission
        </Button>
        <Button size="xs" variant="outline" onClick={() => go({ page: 'control', condition: id, asset: null })}>
          View in 3D
        </Button>
        {decision === 'open' && (
          <>
            <Button size="xs" variant="ghost" onClick={() => decide(id, 'acknowledged')}>
              Acknowledge
            </Button>
            <Button size="xs" variant="ghost" onClick={() => decide(id, 'dismissed')}>
              Dismiss
            </Button>
          </>
        )}
        {(decision === 'acknowledged' || decision === 'acted') && (
          <Button size="xs" variant="ghost" onClick={() => decide(id, 'cleared')}>
            Clear
          </Button>
        )}
        {(decision === 'dismissed' || decision === 'cleared') && (
          <Button size="xs" variant="ghost" onClick={() => decide(id, 'open')}>
            Reopen
          </Button>
        )}
      </footer>
      <Section title="Why the twin raised it">
        <div className="tw-two">
          <span>
            <strong>{readingText(item)}</strong>
            {condition.readingOf}
          </span>
          <span>
            <strong>{chanceText(item)}</strong>
            {likelihoodNote(item)}
          </span>
        </div>
        <OutlookChart
          label={condition.readingOf}
          series={item.series}
          unit={condition.unit}
          formatValue={(value) => value.toFixed(condition.digits)}
          time={0}
          now={0}
          threshold={{ value: condition.rule.high, label: condition.thresholdLabel }}
          formatTime={(time) => clock(site, time)}
        />
        <p>{condition.about}</p>
      </Section>
      <Section title="Provenance">
        <p>
          {condition.provenance} to now.{' '}
          {condition.members.length > 0 &&
            `Likelihood counts ${condition.members.length} runs with the weather and the rates varied.`}
        </p>
        <Sources list={condition.sources} />
      </Section>
    </aside>
  )
}
