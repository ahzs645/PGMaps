import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown, ChevronRight, SlidersHorizontal, X } from 'lucide-react'
import {
  consequenceWords,
  ensembleBand,
  levelSpans,
  shareOver,
  valueAt,
  type RiskLevel,
} from '@pgmaps/geo-toolkit/calculations/watch'
import { LevelStrip } from '@pgmaps/geo-toolkit/ui/level-strip'
import { RiskMatrix } from '@pgmaps/geo-toolkit/ui/risk-matrix'
import { Button } from '@/components/ui/button'
import { SearchInput } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TabBar } from '@/components/ui/tab-bar'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { Drafts } from './CaseCard'
import { clock, conditionNames, inHours, isDrill, levelColors, onRecord, roles, phone } from './model'
import { Dot, Drill, OutlookChart, readingText, Section, Sources } from './parts'
import { RecordSection } from './RecordSection'
import {
  arrange,
  byTime,
  handWords,
  realFirst,
  reallyAt,
  riskAxis,
  riskTicks,
  runsWords,
  showOf,
  shows,
  whenWords,
  workBy,
  workNote,
  type Arrange,
  type RiskGroup,
  type RiskRow,
  type Show,
} from './risk'
import { missionOver, useTwin, type Decision } from './store'

const showNames: Record<Show, string> = { decide: 'To decide', hand: 'In hand', closed: 'Closed' }
const arranged: { value: Arrange; label: string }[] = [
  { value: 'when', label: 'When' },
  { value: 'place', label: 'Place' },
  { value: 'line', label: 'Line' },
  { value: 'matrix', label: 'Matrix' },
]
const levelNow: Record<RiskLevel, string> = { high: 'High now', medium: 'Medium now', low: 'Low now' }
const dismissals = ['Already handled', 'Wrong reading', 'Not ours']
const verbs: Partial<Record<Decision, string>> = {
  acknowledged: 'Acknowledged',
  dismissed: 'Dismissed',
  cleared: 'Cleared',
  open: 'Reopened',
}
const hours = Array.from({ length: 73 }, (_, i) => i)
/** Inside a sentence. Line names keep their capitals. */
const inline = (words: string) => words[0].toLowerCase() + words.slice(1)
const yearOf = (row: RiskRow) => clock(row.site, 0, 'date').slice(-4)

export function RiskPage() {
  const { twin, conditions, condition, live, decisionOf, decide, missions, go, ...state } = useTwin()
  const compact = useMediaQuery(phone)
  const by = arranged.find(({ value }) => value === state.by)?.value ?? 'when'
  const show = shows.find((value) => value === state.show) ?? 'decide'
  const [drills, setDrills] = useState(true)
  const [record, setRecord] = useState(false)
  const [query, setQuery] = useState('')
  const [filtering, setFiltering] = useState(false)
  const [unfolded, setUnfolded] = useState(false)
  const [last, setLast] = useState<{ id: string; words: string; before: Decision; next: string | null } | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const answer = useRef<HTMLDivElement>(null)

  const all = useMemo(
    () =>
      conditions
        .map((item): RiskRow => {
          const decision = decisionOf(item.id)
          return {
            ...live(item, 0),
            id: item.id,
            site: twin.sites.find(({ id }) => id === item.site)!,
            asset: twin.assets.find(({ id }) => id === item.asset)!,
            drill: isDrill(item),
            decision,
            hand: handWords(
              decision,
              missions.filter((mission) => mission.condition === item.id),
            ),
          }
        })
        .sort(realFirst),
    [conditions, twin, live, decisionOf, missions],
  )
  const words = query.trim().toLowerCase()
  const found = all.filter(
    (row) =>
      (drills || !row.drill) &&
      `${row.condition.name} ${conditionNames[row.condition.kind]} ${row.condition.place} ${row.site.name} ${row.site.region} ${row.asset.name} ${row.asset.operator}`
        .toLowerCase()
        .includes(words),
  )
  const rows = found.filter((row) => showOf(row) === show)
  const groups = arrange(rows, by, (site) => clock(site, 0, 'date'))
  // Asked for by name, nothing found stays folded away.
  const isShut = (group: RiskGroup) => !!group.folded && !unfolded && !words && show === 'decide'
  const order = groups.filter((group) => !isShut(group)).flatMap((group) => group.rows)
  // Coming from the map, the condition open there is the one to start with.
  const picked = all.find((row) => row.id === state.row)
  const chosen = picked ?? (compact ? undefined : (all.find((row) => row.id === condition?.id) ?? order[0] ?? all[0]))
  const pick = (id: string | null) => go({ row: id, quiet: !compact || !id })

  // On a phone the details cover the list: the reading starts at their title, and goes back to the row after.
  const title = useRef<HTMLHeadingElement>(null)
  const sheet = compact && !!picked
  const was = useRef<string | null>(null)
  useEffect(() => {
    if (sheet) {
      was.current = picked!.id
      title.current?.focus()
    } else if (was.current) {
      list.current?.querySelector<HTMLElement>(`[data-row="${was.current}"]`)?.focus()
      was.current = null
    }
    // Only opening and closing move the focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet])

  const settle = (row: RiskRow, decision: Decision, why?: string) => {
    const at = order.findIndex((item) => item.id === row.id)
    const next = at < 0 ? null : (order[at + 1] ?? order[at - 1])
    decide(row.id, decision, why)
    setLast({
      id: row.id,
      words: `${verbs[decision]}: ${row.condition.name}`,
      before: row.decision,
      next: next?.id ?? null,
    })
    pick(row.id)
    // The button pressed is gone, so the keyboard would start again at the top of the page.
    requestAnimationFrame(() => answer.current?.querySelector('button')?.focus())
  }
  const walk = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    const id = (event.target as HTMLElement).dataset.row
    const next = step && id && order[order.findIndex((row) => row.id === id) + step]
    if (!next) return
    event.preventDefault()
    list.current?.querySelector<HTMLElement>(`[data-row="${next.id}"]`)?.focus()
    if (!compact) pick(next.id)
  }

  const search = (
    <SearchInput
      icon
      aria-label="Filter by name, place or line"
      placeholder="Name, place or line"
      value={query}
      onChange={(event) => setQuery(event.target.value)}
      onClear={() => setQuery('')}
    />
  )
  const pickBy = (
    <SegmentedControl
      label="Arrange by"
      fullWidth={compact}
      value={by}
      options={arranged}
      onChange={(value) => go({ by: value === 'when' ? null : value, quiet: true })}
    />
  )
  const pickShow = (
    <SegmentedControl
      label="Show"
      fullWidth={compact}
      value={show}
      options={shows.map((value) => ({
        value,
        label: `${showNames[value]} ${found.filter((row) => showOf(row) === value).length}`,
      }))}
      onChange={(value) => go({ show: value === 'decide' ? null : value, quiet: true })}
    />
  )
  const ticks = (
    <span className="tw-ticks">
      <label>
        <input type="checkbox" checked={drills} onChange={() => setDrills(!drills)} />
        Drills
      </label>
      <label title="Marks the first reading on record past the limit. It may have got there earlier, between readings">
        <input type="checkbox" checked={record} onChange={() => setRecord(!record)} />
        What happened
      </label>
    </span>
  )

  return (
    <div className="tw-page tw-risk">
      <div className="tw-riskmain" ref={list}>
        <header className="tw-pagehead">
          <div>
            <h1>Risk</h1>
            <p>A demonstration. Each place is replayed from its own day and stopped at its own now.</p>
          </div>
          {!compact && search}
        </header>
        <Brief rows={all} onPick={pick} />
        {compact ? (
          <div className="tw-risktools">
            <div>
              {pickShow}
              <button
                type="button"
                className="tw-filterbtn"
                aria-label="Filter"
                aria-expanded={filtering}
                data-used={Boolean(query || record || !drills) || undefined}
                onClick={() => setFiltering(!filtering)}
              >
                <SlidersHorizontal size={16} />
              </button>
            </div>
            {filtering && (
              <>
                {search}
                {ticks}
              </>
            )}
            {pickBy}
          </div>
        ) : (
          <div className="tw-risktools">
            {pickBy}
            {pickShow}
            {ticks}
          </div>
        )}
        {!rows.length ? (
          <p className="tw-empty">
            {words ? `Nothing under ${showNames[show].toLowerCase()} matches "${query.trim()}".` : 'Nothing here.'}
          </p>
        ) : by === 'matrix' ? (
          <>
            <RiskMatrix
              items={[...rows].sort(byTime).map((row) => ({
                id: row.id,
                label: row.condition.name,
                detail: `${row.condition.place}, ${whenWords(row).toLowerCase()}`,
                level: row.level,
                likelihood: row.likelihood,
                consequence: row.condition.consequence,
              }))}
              selectedId={chosen?.id}
              onSelect={pick}
              colors={levelColors}
              rowHeight={68}
            />
            <p className="tw-legend">
              Up: how likely it is to be high within 24 h, by the varied runs or the report. Across: what it would mean,
              set by hand. The shape and colour are the level now.
            </p>
          </>
        ) : (
          <div onKeyDown={walk}>
            <table className="tw-risklist">
              <caption className="sr-only">
                Conditions, {showNames[show].toLowerCase()}, by {by}
              </caption>
              <thead>
                <tr>
                  <th scope="col">High risk</th>
                  <th scope="col">Condition</th>
                  <th scope="col">
                    <span className="sr-only">The next three days</span>
                    <span className="tw-axis" aria-hidden="true">
                      {riskTicks.map(({ time, label }) => (
                        <i key={time} data-at={time} style={{ left: `${riskAxis.position(time) * 100}%` }}>
                          {label}
                        </i>
                      ))}
                    </span>
                  </th>
                  <th scope="col" title="How many of the varied runs are high within 24 h">
                    Within 24 h
                  </th>
                  <th scope="col" title="What it would mean for the line, set by hand">
                    Impact
                  </th>
                  <th scope="col" title="When the planned work has to start to be done in time">
                    Start work
                  </th>
                </tr>
              </thead>
              {groups.map((group) => (
                <tbody key={group.id}>
                  <tr className="tw-riskgroup">
                    <th scope="rowgroup" colSpan={6}>
                      {group.folded && show === 'decide' && !words ? (
                        <button type="button" aria-expanded={!isShut(group)} onClick={() => setUnfolded(!unfolded)}>
                          {isShut(group) ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                          {group.title} <span>{group.rows.length}</span>
                        </button>
                      ) : (
                        <>
                          {group.title} <span>{[group.detail, group.rows.length].filter(Boolean).join(' · ')}</span>
                        </>
                      )}
                    </th>
                  </tr>
                  {!isShut(group) &&
                    group.rows.map((row) => (
                      <Row key={row.id} row={row} by={by} on={row.id === chosen?.id} record={record} onPick={pick} />
                    ))}
                </tbody>
              ))}
            </table>
            <ul className="tw-riskkey" aria-label="Key">
              <li>
                <i data-key="high" /> High
              </li>
              <li>
                <i data-key="medium" /> Medium
              </li>
              <li>
                <i data-key="low" /> Low
              </li>
              <li>
                <i data-key="possible" /> High in 1 run of 10 or more
              </li>
              <li>
                <i data-key="report" /> Reported, no outlook
              </li>
              {record && (
                <li>
                  <i data-key="mark" /> Really got there
                </li>
              )}
            </ul>
          </div>
        )}
      </div>
      {chosen && (
        <aside
          className="tw-riskside"
          aria-label="Details"
          key={chosen.id}
          onKeyDown={(event) => compact && event.key === 'Escape' && pick(null)}
        >
          {compact && (
            <button type="button" className="tw-riskclose" aria-label="Close details" onClick={() => pick(null)}>
              <X size={18} />
            </button>
          )}
          <Details
            row={chosen}
            heading={title}
            record={record}
            onDecide={(decision, why) => settle(chosen, decision, why)}
          >
            <div ref={answer} role="status">
              {last?.id === chosen.id && (
                <p className="tw-riskdone">
                  <span>{last.words}</span>
                  {last.next && last.next !== chosen.id && (
                    <button type="button" className="tw-link" onClick={() => pick(last.next)}>
                      Next one <ChevronRight size={12} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="tw-link"
                    onClick={() => {
                      decide(last.id, last.before)
                      setLast(null)
                      title.current?.focus()
                    }}
                  >
                    Undo
                  </button>
                </p>
              )}
            </div>
          </Details>
        </aside>
      )}
    </div>
  )
}

/** What a manager with a minute asks: the worst of it, what comes next, and who has it. Drills are left out. */
function Brief({ rows, onPick }: { rows: readonly RiskRow[]; onPick: (id: string) => void }) {
  const real = rows.filter((row) => !row.drill && showOf(row) !== 'closed')
  const high = real.filter((row) => row.level === 'high')
  const soon = real.filter((row) => row.level !== 'high' && row.crossing !== null && row.crossing <= 24)
  const pressing = [...high, ...soon]
  const held = pressing.filter((row) => row.hand)
  const free = pressing.find((row) => !row.hand)
  const facts = [
    {
      label: 'High now',
      count: high.length,
      row: high[0],
      text: high[0] && `Gravest: ${inline(high[0].condition.name)}, ${high[0].asset.name}, ${yearOf(high[0])}`,
    },
    {
      label: 'More within 24\u00a0h',
      count: soon.length,
      row: soon[0],
      text: soon[0] && `First: ${inline(soon[0].condition.name)}, ${soon[0].condition.place}, ${whenWords(soon[0])}`,
    },
    {
      label: 'Nobody on it yet',
      count: pressing.length - held.length,
      row: free,
      text: held.length
        ? `In hand: ${held.map((row) => `${inline(row.condition.name)} (${inline(row.hand)})`).join(', ')}`
        : 'No one is out on any of them',
    },
  ]
  return (
    <ul className="tw-brief" aria-label="In short, drills left out">
      {facts.map(({ label, count, row, text }) => (
        <li key={label}>
          <button type="button" disabled={!row} onClick={() => row && onPick(row.id)}>
            <strong>{count}</strong>
            <span>
              <b>{label}</b>
              <small title={text}>{text ?? 'None'}</small>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function Row({
  row,
  by,
  on,
  record,
  onPick,
}: {
  row: RiskRow
  by: Arrange
  on: boolean
  record: boolean
  onPick: (id: string) => void
}) {
  const { condition, series, site } = row
  const { rule, members } = condition
  const strip = useMemo(() => {
    const last = series[series.length - 1][0]
    const end = Math.min(72, last)
    const counted = shareOver(
      members,
      rule.high,
      rule.direction,
      hours.filter((hour) => hour <= end),
    )
    return {
      spans: levelSpans(series, rule, Math.max(-3, series[0][0]), end),
      possible: levelSpans(counted, { direction: 'above', high: 0.1 }, 0, end).filter(({ level }) => level === 'high'),
    }
  }, [series, members, rule])
  const really = record ? reallyAt(condition) : null
  const start = workBy(row)
  const when = whenWords(row)
  return (
    <tr className="tw-riskrow" data-on={on || undefined} onClick={() => onPick(row.id)}>
      <td data-cell="when">
        <Dot level={row.level} />
        <span className="sr-only">{levelNow[row.level]},</span> {when}
      </td>
      <td data-cell="name">
        <button type="button" data-row={row.id} aria-pressed={on}>
          <b>{condition.name}</b> <Drill condition={condition} />
          <span>
            {condition.place}
            {by !== 'place' && !row.drill && ` · ${yearOf(row)}`}
          </span>
          {row.hand && <em>{row.hand}</em>}
        </button>
      </td>
      <td data-cell="strip">
        <LevelStrip
          label={`${levelNow[row.level]}${row.level === 'high' ? '' : row.crossing === null ? ', stays under high' : `, high ${when}`}${really === null ? '' : `, on record ${inHours(really)}`}`}
          spans={strip.spans}
          possible={strip.possible}
          unknownFrom={onRecord(condition) ? 0 : undefined}
          scale={riskAxis}
          grid={[6, 12, 24, 48]}
          colors={levelColors}
          mark={
            really === null || really > 72
              ? undefined
              : { time: really, label: `First on record past the limit ${clock(site, really)}` }
          }
        />
      </td>
      <td data-cell="runs">{runsWords(row)}</td>
      <td data-cell="impact">{consequenceWords(condition.consequence)}</td>
      <td data-cell="work" data-late={start !== null && start <= 0 ? true : undefined}>
        {start === null ? (
          <span aria-label="No planned work to time">–</span>
        ) : start <= 0 ? (
          'Too late'
        ) : (
          inHours(start)
        )}
      </td>
    </tr>
  )
}

function Details({
  row,
  heading,
  record,
  onDecide,
  children,
}: {
  row: RiskRow
  heading: React.RefObject<HTMLHeadingElement | null>
  record: boolean
  onDecide: (decision: Decision, why?: string) => void
  children: React.ReactNode
}) {
  const { missions, role, setRole, setDialog, go } = useTwin()
  const [asking, setAsking] = useState(false)
  const { condition, site, decision, level, crossing } = row
  const { recorded, members } = condition
  const [series, band] = useMemo(() => {
    // Cut on the ends of the axis, not at the last sample inside them.
    const [from, to] = [Math.max(-24, row.series[0][0]), Math.min(72, row.series[row.series.length - 1][0])]
    const cut = [
      [from, valueAt(row.series, from)] as const,
      ...row.series.filter(([time]) => time > from && time < to),
      [to, valueAt(row.series, to)] as const,
    ]
    return [
      cut,
      ensembleBand(
        members,
        cut.map(([time]) => time).filter((time) => time >= 0),
      ),
    ]
  }, [row.series, members])
  const really = reallyAt(condition)
  const out = missions.filter((mission) => mission.condition === condition.id && !missionOver(mission))
  const work = workNote(row, site)
  const closed = showOf(row) === 'closed'
  return (
    <>
      <p className="tw-risknow">
        <Dot level={level} /> {levelNow[level]}
        {level !== 'high' && (crossing === null ? ', stays under high' : `, high ${whenWords(row)}`)}{' '}
        <Drill condition={condition} />
      </p>
      <h2 ref={heading} tabIndex={-1}>
        {condition.name}
      </h2>
      <p className="tw-place">
        {condition.place}, {clock(site, 0, 'date')}
      </p>
      {out.map((mission) => (
        <button
          key={mission.id}
          type="button"
          className="tw-riskout"
          onClick={() => go({ page: 'missions', mission: mission.id })}
        >
          <span>
            <b>{handWords('open', [mission])}</b> {mission.title}, {mission.id}
          </span>
          <ChevronRight size={14} />
        </button>
      ))}
      {children}
      <Section title="What to do">
        <TabBar
          label="Advice for"
          idPrefix="role"
          stretch
          value={role}
          onChange={setRole}
          options={roles.map((name) => ({ value: name, label: name }))}
        />
        <p role="tabpanel" id={`role-panel-${role}`} aria-labelledby={`role-tab-${role}`}>
          {condition.recommendation[role]}
        </p>
        {work && <p className="tw-riskwork">{work}</p>}
        <footer className="tw-foot">
          <Button size="xs" onClick={() => setDialog({ kind: 'mission', condition: condition.id })}>
            New mission
          </Button>
          <Button
            size="xs"
            variant="outline"
            onClick={() => go({ page: 'control', condition: condition.id, asset: null })}
          >
            View in 3D
          </Button>
          {decision === 'open' && (
            <Button size="xs" variant="outline" onClick={() => onDecide('acknowledged')}>
              Acknowledge
            </Button>
          )}
          {!closed && decision !== 'open' && (
            <Button size="xs" variant="outline" onClick={() => onDecide('cleared')}>
              Clear
            </Button>
          )}
          {!closed && (
            <Button size="xs" variant="ghost" aria-expanded={asking} onClick={() => setAsking(!asking)}>
              Dismiss
            </Button>
          )}
          {closed && (
            <Button size="xs" variant="outline" onClick={() => onDecide('open')}>
              Reopen
            </Button>
          )}
        </footer>
        {asking && !closed && (
          <div className="tw-riskwhy" role="group" aria-label="Why dismiss it">
            <span>Why?</span>
            {dismissals.map((why) => (
              <Button
                key={why}
                size="xs"
                variant="secondary"
                onClick={() => {
                  setAsking(false)
                  onDecide('dismissed', why)
                }}
              >
                {why}
              </Button>
            ))}
          </div>
        )}
      </Section>
      <Section
        title={`${condition.readingOf[0].toUpperCase()}${condition.readingOf.slice(1)}`}
        detail={band.length ? `shaded: 8 in 10 of ${members.length} runs` : undefined}
      >
        <OutlookChart
          label={condition.readingOf}
          series={series}
          band={band.length ? band : undefined}
          compare={record ? recorded : undefined}
          unit={condition.unit}
          formatValue={(value) => value.toFixed(condition.digits)}
          time={0}
          now={0}
          threshold={{ value: condition.rule.high, label: condition.thresholdLabel }}
          formatTime={(time) => clock(site, time)}
          height={120}
        />
        <dl className="tw-riskfacts">
          <div>
            <dt>Now</dt>
            <dd>{readingText(row)}</dd>
          </div>
          <div>
            <dt>Reaches high</dt>
            <dd>{level === 'high' ? 'Already' : crossing === null ? 'Not in this outlook' : clock(site, crossing)}</dd>
          </div>
          <div>
            <dt>Within 24 h</dt>
            <dd>{runsWords(row)}</dd>
          </div>
          <div>
            <dt>Comes from</dt>
            <dd>{condition.provenance}</dd>
          </div>
          {record && really !== null && level !== 'high' && (
            <div>
              <dt>First on record past it</dt>
              <dd title={recorded!.label}>{clock(site, really)}</dd>
            </div>
          )}
        </dl>
      </Section>
      <RecordSection condition={condition} site={site} />
      <Section
        title="What it would mean"
        detail={`${consequenceWords(condition.consequence).toLowerCase()}, set by hand`}
      >
        <p>
          <b>{condition.impact.title}.</b> {condition.impact.text}
        </p>
      </Section>
      {!closed && <Drafts condition={condition} quiet />}
      <Section title="Why it was raised">
        <p>{condition.about}</p>
        <Sources list={condition.sources} />
      </Section>
    </>
  )
}
