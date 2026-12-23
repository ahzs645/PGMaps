import { digOf } from './land'
import { LandSection } from './LandSection'
import { crossingsOf, exposureOf, linesOf, sharedGround } from './exposure'
import { LineScope } from './LineScope'
import { RecordSection } from './RecordSection'
import { PeopleSection } from './PeopleSection'
import { SlopeSection } from './SlopeSection'
import { failsAt, failureMark, failureWords } from './failure'
import { FailureNote } from './FailureNote'
import { wallTime } from './shiftLog'
import { ArrowLeft, Check, ChevronRight, Cylinder, Plus, UtilityPole } from 'lucide-react'
import { crossingTime, valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { missionAt } from '@pgmaps/geo-toolkit/calculations/mission-plan'
import { Sparkline } from '@pgmaps/geo-toolkit/ui/sparkline'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StyledSelect } from '@/components/ui/styled-select'
import {
  clock,
  formatReading,
  hoursApart,
  inHours,
  isDrill,
  roles,
  type Role,
  type TwinLine,
  type TwinSite,
  onRecord,
  sourceAt,
  midSentence,
} from './model'
import { ForecastMiss, HappenedSwitch } from './ForecastPanel'
import { CaseCard } from './CaseCard'
import { FireOutlook } from './TwinMap'
import {
  chanceText,
  ConditionIcon,
  Drill,
  crossingText,
  Dot,
  likelihoodText,
  Meter,
  readingText,
  Section,
  Sources,
  Spark,
  Stepper,
  OutlookChart,
} from './parts'
import { missionOver, missionRunning, useTwin, type Live } from './store'

const rank = { high: 0, medium: 1, low: 2 }
/** Past its threshold, or with the best estimate getting there inside a day. */
export const isPressing = ({ level, crossing }: Pick<Live, 'level' | 'crossing'>) =>
  level === 'high' || (crossing !== null && crossing <= 24)
/** What presses first, and the worst of it by likelihood and consequence: a fire four hours off is not behind dry fuel. */
export const byRisk = (a: Live, b: Live) =>
  Number(isPressing(b)) - Number(isPressing(a)) ||
  (isPressing(a) ? 0 : rank[a.level] - rank[b.level]) ||
  b.likelihood * b.condition.consequence - a.likelihood * a.condition.consequence

/** Changes of level ahead in every condition of a site. */
export function crossings(site: TwinSite, live: (item: TwinSite['conditions'][number], at?: number) => Live) {
  return site.conditions
    .flatMap((condition) => {
      const { series } = live(condition, 0)
      const { direction, high, medium } = condition.rule
      const at = (threshold: number | undefined) =>
        threshold === undefined ? null : crossingTime(series, threshold, direction, 0)
      const [toHigh, toMedium] = [at(high), at(medium)]
      const marks: { level: 'high' | 'medium'; time: number | null; slides?: boolean }[] = [
        { level: 'high', time: toHigh },
        { level: 'medium', time: toMedium },
        { level: 'high', time: failsAt(condition, series), slides: true },
      ]
      return marks
        .flatMap(({ time, ...mark }) => (time !== null && time > 0.05 ? [{ ...mark, time }] : []))
        .map((mark) => ({
          ...mark,
          id: `${condition.id}-${mark.slides ? 'slide' : mark.level}`,
          condition,
          label: mark.slides ? 'The slope would slide' : `${condition.name} reaches ${mark.level} risk`,
        }))
    })
    .sort((a, b) => a.time - b.time)
}

export function OverviewPanel() {
  const { site, live, go, missions, setDialog, decisionOf, setTime, time } = useTwin()
  const lives = site.conditions.map((item) => live(item)).sort(byRisk)
  const count = (level: Live['level']) => lives.filter((item) => item.level === level).length
  const ahead = crossings(site, live)
  const here = missions.filter((item) => item.site === site.id)
  const recommended = lives
    .filter((item) => item.level !== 'low' && decisionOf(item.condition.id) === 'open')
    .slice(0, 3)
  const shared = sharedGround(site)
  const summary = [count('high') && `${count('high')} high`, count('medium') && `${count('medium')} medium`]
    .filter(Boolean)
    .join(', ')
  return (
    <>
      <Section title="Conditions" detail={summary || 'all low'}>
        <ul className="tw-list">
          {lives.map((item) => (
            <li key={item.condition.id}>
              <button type="button" onClick={() => go({ condition: item.condition.id, asset: null })}>
                <Dot level={item.level} />
                <span>
                  <b>
                    {item.condition.name} <Drill condition={item.condition} />
                  </b>
                  <small>
                    {item.condition.place}, {readingText(item)}
                  </small>
                </span>
                <span className="tw-right">
                  <b>{chanceText(item)}</b>
                  <small>{onRecord(item.condition) ? 'reported' : likelihoodText(item)}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Events">
        <ul className="tw-list">
          {ahead.slice(0, 4).map((mark) => (
            <li key={mark.id}>
              <button
                type="button"
                onClick={() => {
                  setTime(mark.time)
                  go({ condition: mark.condition.id, asset: null })
                }}
              >
                <Dot level={mark.level} />
                <span>
                  <b>{mark.label}</b>
                  <small>{mark.condition.place}</small>
                </span>
                <span className="tw-right">
                  <small>{inHours(mark.time - time)}</small>
                </span>
                <ChevronRight size={13} />
              </button>
            </li>
          ))}
          {!ahead.length && <li className="tw-empty">No change of level in this outlook.</li>}
        </ul>
      </Section>
      {shared.length > 0 && (
        <Section title="Ground two pipelines share" detail="under 60 m apart">
          <ul className="tw-list">
            {shared.map((item) => {
              const [a, b] = item.lines.map((id) => site.lines.find((line) => line.id === id)!.name)
              const cross = item.closest === 0
              return (
                <li key={`${item.lines[0]}-${item.from}`}>
                  <button
                    type="button"
                    onClick={() => {
                      const at = crossingsOf(site).find(
                        (entry) =>
                          entry.kind === 'pipe' &&
                          entry.line === item.lines[0] &&
                          entry.along >= item.from - 60 &&
                          entry.along <= item.to + 60,
                      )
                      go({ pipe: `${item.lines[0]}:${((at?.along ?? (item.from + item.to) / 2) / 1000).toFixed(2)}` })
                    }}
                  >
                    <span>
                      <b>
                        km {(item.from / 1000).toFixed(1)}
                        {item.to - item.from >= 100 && ` to ${(item.to / 1000).toFixed(1)}`}
                      </b>
                      <small>
                        {a} and {b}
                      </small>
                    </span>
                    <span className="tw-right">
                      <small>{cross ? 'they cross' : `${Math.round(item.closest)} m at closest`}</small>
                    </span>
                    <ChevronRight size={13} />
                  </button>
                </li>
              )
            })}
          </ul>
          <p className="tw-legend">
            One dig, slide or break here can reach both. Kilometres are along the first line named.
          </p>
        </Section>
      )}
      {recommended.length > 0 && (
        <Section title="Recommended">
          <ul className="tw-list">
            {recommended.map(({ condition }) => (
              <li key={condition.id} className="tw-do">
                <span>
                  <b>{condition.actions[0]?.title ?? 'Send someone to look'}</b>
                  <small>
                    {condition.name}, {condition.place}
                  </small>
                </span>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => setDialog({ kind: 'mission', condition: condition.id })}
                >
                  New mission
                </Button>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section
        title="Missions, simulated"
        detail={
          <button
            type="button"
            className="tw-link"
            onClick={() => setDialog({ kind: 'mission', condition: lives[0].condition.id })}
          >
            <Plus size={11} /> New mission
          </button>
        }
      >
        <ul className="tw-list">
          {here.map((mission) => {
            const at = missionAt(mission.phases, mission.elapsed ?? -1)
            return (
              <li key={mission.id}>
                <button type="button" onClick={() => go({ page: 'missions', mission: mission.id })}>
                  <span>
                    <b>{mission.title}</b>
                    <small>
                      {mission.id}, {mission.crew}
                    </small>
                  </span>
                  <span className="tw-right">
                    <small>
                      {missionRunning(mission)
                        ? `${at.phase?.label ?? 'Running'}, ${Math.round(at.share * 100)}%`
                        : mission.stopped
                          ? mission.cancelled
                            ? 'Cancelled'
                            : 'Stopped'
                          : missionOver(mission)
                            ? 'Done'
                            : clock(site, mission.start, 'hour')}
                    </small>
                  </span>
                </button>
              </li>
            )
          })}
          {!here.length && <li className="tw-empty">No missions planned.</li>}
        </ul>
      </Section>
    </>
  )
}

export function ConditionPanel() {
  const state = useTwin()
  const {
    condition,
    site,
    time,
    setTime,
    live,
    go,
    decide,
    decisionOf,
    setDialog,
    role,
    setRole,
    fireView,
    setFireView,
    happened,
  } = state
  if (!condition) return null
  const item = live(condition)
  const decision = decisionOf(condition.id)
  const now = live(condition, 0)
  const next = crossingText(item, time, site)
  // How long until the threshold if the last day's trend went on, against the outlook.
  const pace = (now.value - valueAt(now.series, -12)) / 12
  const gap = condition.rule.high - now.value
  const steady = pace !== 0 && gap / pace > 0 && gap / pace < 400 ? gap / pace : null
  const outlook = now.crossing
  const longest = Math.max(steady ?? 0, outlook ?? 0, 1)
  const heading = condition.members.length > 0 && now.level !== 'high'
  const dig = digOf(state.twin.digs, condition)
  const by = state.decidedBy(condition.id)
  const own = exposureOf(site, condition, 'high', time)[0]
  const onLine = own && { line: site.lines.find(({ id }) => id === own.line)!, along: (own.from + own.to) / 2 }
  const sent = state.missions.filter((mission) => mission.condition === condition.id)
  // The timeline starts a day before now.
  const passes = (site.fire?.passes ?? []).filter((pass) => pass.time >= -24 && pass.time <= site.end)
  return (
    <>
      <div className="tw-top">
        <button type="button" className="tw-link" onClick={() => go({ condition: null })}>
          <ArrowLeft size={13} /> Back
        </button>
      </div>
      <h2>{condition.name}</h2>
      <p className="tw-place">{condition.place}</p>
      {onLine && <LineScope line={onLine.line} level="place" along={onLine.along} ruler={false} />}
      <CaseCard item={item} />
      <FailureNote item={item} />
      {condition.kind === 'slope' && <SlopeSection condition={condition} />}
      {condition.kind === 'rupture' && onLine && <PeopleSection line={onLine.line} from={onLine.along} broke />}
      {condition.kind === 'fire' && (
        <Section title="Fire outlook on the map" detail={fireView === 'chance' ? 'ground reached in 24 h' : undefined}>
          <FireOutlook value={fireView} onChange={setFireView} />
          <p className="tw-legend">
            {fireView === 'chance'
              ? 'Each contour holds the ground that 90%, 50% or 10% of the varied runs reach within 24 h.'
              : fireView === 'hours'
                ? 'The edge after 1, 3, 6, 12 and 24 h. Press an hour on the map to move the clock there.'
                : 'Only the edge at the time shown.'}
          </p>
        </Section>
      )}
      <OutlookChart
        label={`${condition.name}, ${condition.readingOf}`}
        series={item.series}
        compare={happened ? condition.recorded : undefined}
        seriesLabel="Outlook"
        unit={condition.unit}
        formatValue={(value) => value.toFixed(condition.digits)}
        time={time}
        now={0}
        threshold={{ value: condition.rule.high, label: condition.thresholdLabel }}
        formatTime={(at) => clock(site, at, 'full')}
        onTimeChange={setTime}
        events={failureMark(site, failsAt(condition, item.series))}
        height={112}
      />
      <p className="tw-legend">
        <span className="tw-prov">{condition.provenance}</span>{' '}
        {condition.provenance === 'Simulated'
          ? isDrill(condition)
            ? 'made up for practice'
            : 'from the rain and wind recorded to now, and forecast after it'
          : `to now, ${sourceAt(condition, 1).toLowerCase()} after it`}
        {condition.recorded ? (
          <HappenedSwitch label={`What happened: ${midSentence(condition.recorded.label)} (dashed)`} />
        ) : (
          condition.happened && <HappenedSwitch />
        )}
      </p>
      <ForecastMiss site={site} condition={condition} />
      <button
        type="button"
        className="tw-next"
        disabled={item.crossing === null}
        onClick={() => item.crossing !== null && setTime(item.crossing)}
      >
        <Dot level={item.level === 'high' || item.crossing !== null ? 'high' : 'low'} />
        <span>
          <b>{next.title}</b>
          <small>{next.detail}</small>
        </span>
        <ChevronRight size={14} />
      </button>
      <RecordSection condition={condition} site={site} />
      <div className="tw-impact" data-level={item.level}>
        <h3>Impact on the asset</h3>
        <b>{condition.impact.title}</b>
        <p>{condition.impact.text}</p>
      </div>
      {heading && (
        <Section title="Where it's heading" detail="time to the threshold">
          {(
            [
              ["At today's rate", steady],
              ['With the outlook', outlook],
            ] as const
          ).map(([label, value]) => (
            <Meter
              key={label}
              label={label}
              detail={value === null ? 'not reached' : hoursApart(value)}
              share={value === null ? 0 : (value / longest) * 100}
            />
          ))}
        </Section>
      )}
      <Section title="What drives it" detail="weights are a judgement">
        {condition.drivers.map((driver) => (
          <Meter
            key={driver.label}
            label={`${driver.label}, ${driver.share}%`}
            detail={driver.now}
            share={driver.share}
          />
        ))}
      </Section>
      {condition.evidence && (
        <Section title="Evidence">
          <EvidencePair condition={condition} />
        </Section>
      )}
      <Section title="Recommended for">
        <StyledSelect aria-label="Role" value={role} onValueChange={(value) => setRole(value as Role)}>
          {roles.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </StyledSelect>
        <p>{condition.recommendation[role]}</p>
      </Section>
      {condition.kind === 'fire' && passes.length > 0 && (
        <Section title="Satellite passes" detail="hotspots seen">
          <ul className="tw-passes">
            {passes.map((pass) => (
              <li key={pass.time}>
                <button
                  type="button"
                  aria-pressed={Math.abs(pass.time - time) < 0.02}
                  title={pass.satellite}
                  onClick={() => setTime(pass.time)}
                >
                  {clock(site, pass.time)} <b>{pass.count}</b>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {sent.length > 0 && (
        <Section title="Missions sent to it">
          <ul className="tw-list">
            {sent.map((mission) => {
              const at = missionAt(mission.phases, mission.elapsed ?? -1)
              return (
                <li key={mission.id}>
                  <button type="button" onClick={() => go({ page: 'missions', mission: mission.id })}>
                    <span>
                      <b>{mission.title}</b>
                      <small>{mission.crew}</small>
                    </span>
                    <span className="tw-right">
                      <small>
                        {mission.stopped
                          ? mission.cancelled
                            ? 'Cancelled'
                            : 'Stopped'
                          : missionRunning(mission)
                            ? `${at.phase?.label ?? 'Running'}, ${Math.round(at.share * 100)}%`
                            : missionOver(mission)
                              ? 'Done'
                              : clock(site, mission.start, 'hour')}
                      </small>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </Section>
      )}
      {dig && <LandSection dig={dig} />}
      <Sources list={condition.sources} />
      <footer className="tw-foot">
        <Button size="xs" onClick={() => go({ page: 'session' })}>
          Start session
        </Button>
        <Button size="xs" variant="outline" onClick={() => setDialog({ kind: 'mission', condition: condition.id })}>
          New mission
        </Button>
        <Button size="xs" variant="outline" onClick={() => go({ mode: 'simulate' })}>
          Simulate
        </Button>
        {decision === 'open' ? (
          <Button size="xs" variant="ghost" onClick={() => decide(condition.id, 'acknowledged')}>
            Acknowledge
          </Button>
        ) : (
          <span className="tw-ok">
            <Check size={12} /> {decision[0].toUpperCase() + decision.slice(1)}
            {by && ` by ${by.who}, ${wallTime(by.at)}`}
          </span>
        )}
      </footer>
    </>
  )
}

export function EvidencePair({ condition }: { condition: Live['condition'] }) {
  const { evidence } = condition
  if (!evidence) return null
  return (
    <div className="tw-evidence">
      <figure>
        <img src={evidence.before} alt={`${condition.place} before, ${evidence.beforeCaption}`} />
        <figcaption>
          <b>Before</b> {evidence.beforeCaption}
        </figcaption>
      </figure>
      <figure className={['erosion', 'rupture'].includes(condition.kind) ? 'is-after' : undefined}>
        <img src={evidence.after} alt={`${condition.place} after, ${evidence.afterCaption}`} />
        <figcaption>
          <b>After</b> {evidence.afterCaption}
        </figcaption>
      </figure>
      <p>{evidence.note} Contains modified Copernicus Sentinel data.</p>
    </div>
  )
}

export function AssetPanel() {
  const { asset, twin, go, site, live, time, lineParam } = useTwin()
  if (!asset) return null
  const index = twin.assets.indexOf(asset)
  const lines = linesOf(site, asset.id)
  const line: TwinLine | undefined = lines.find((item) => item.id === lineParam) ?? lines[0]
  const open = site.conditions
    .filter((item) => item.asset === asset.id)
    .map((item) => live(item))
    .sort(byRisk)
  const station = site.stations[0]
  const window = (series: typeof station.temp) => Array.from({ length: 25 }, (_, i) => valueAt(series, time - 24 + i))
  const readings = [
    ...open.map((item) => ({
      name: item.condition.readingOf,
      value: readingText(item),
      spark: <Spark item={item} />,
      from: sourceAt(item.condition, time) as string,
    })),
    {
      name: 'air temperature',
      value: `${valueAt(station.temp, time).toFixed(0)} °C`,
      spark: <Sparkline values={window(station.temp)} />,
      from: time > 0.05 ? 'Forecast' : 'Measured',
    },
    {
      name: 'hourly wind',
      value: `${valueAt(station.wind, time).toFixed(0)} km/h`,
      spark: <Sparkline values={window(station.wind)} />,
      from: time > 0.05 ? 'Forecast' : 'Measured',
    },
    {
      name: 'rain, last hour',
      value: `${valueAt(station.rain, time).toFixed(1)} mm`,
      spark: <Sparkline values={window(station.rain)} />,
      from: time > 0.05 ? 'Forecast' : 'Measured',
    },
  ].filter((row, i, all) => all.findIndex((other) => other.name === row.name) === i)
  return (
    <>
      <Stepper
        noun="asset"
        icon={line?.kind === 'power' ? UtilityPole : Cylinder}
        index={index}
        count={twin.assets.length}
        round
        onStep={(next) => go({ asset: twin.assets[next].id, site: null, condition: null })}
        onClose={() => go({ asset: null, site: site.id })}
      />
      <h2>{asset.name}</h2>
      <p className="tw-place">
        {asset.operator !== asset.name && `${asset.operator}, `}
        {asset.km.toFixed(1)} km inside this area
      </p>
      <p className="tw-chips">
        {asset.tags.map((tag) => (
          <span key={tag}>{tag}</span>
        ))}
      </p>
      {line && lines.length > 1 && (
        <SegmentedControl
          label="Line"
          value={line.id}
          options={lines.map(({ id, name }) => ({ value: id, label: name }))}
          onChange={(id) => go({ line: id, quiet: true })}
        />
      )}
      {line && <LineScope key={line.id} line={line} level="line" />}
      <Section title="Open conditions" detail={String(open.length)}>
        <ul className="tw-list">
          {open.map((item) => (
            <li key={item.condition.id}>
              <button type="button" onClick={() => go({ condition: item.condition.id })}>
                <Dot level={item.level} />
                <span>
                  <b>{item.condition.name}</b>
                  <small>{item.condition.place}</small>
                </span>
                <span className="tw-right">
                  <b>{chanceText(item)}</b>
                  <small>{onRecord(item.condition) ? 'reported' : likelihoodText(item)}</small>
                </span>
              </button>
            </li>
          ))}
          {!open.length && <li className="tw-empty">Nothing open on this asset.</li>}
        </ul>
      </Section>
      <Section title="Readings" detail={`${station.name}, ${clock(site, time, 'hour')}`}>
        <ul className="tw-readings">
          {readings.map((row) => (
            <li key={row.name}>
              <span>{row.name}</span>
              {row.spark}
              <b>{row.value}</b>
              <small>{row.from}</small>
            </li>
          ))}
        </ul>
      </Section>
      <Sources list={[asset.source]} />
    </>
  )
}

/** Cards on the four stretches of line nearest the condition, shown while simulating. */
export function SpanCards() {
  const { condition, live, site, time } = useTwin()
  if (!condition) return null
  const item = live(condition)
  const chosen = [item, ...site.conditions.filter((other) => other !== condition).map((other) => live(other))].slice(
    0,
    3,
  )
  return (
    <div className="tw-spans">
      {chosen.map((entry) => (
        <div key={entry.condition.id} className="tw-card">
          <span>
            <ConditionIcon kind={entry.condition.kind} size={11} /> {entry.condition.place}
          </span>
          <div className="tw-row">
            <strong>{formatReading(entry.condition, entry.value)}</strong>
            <Spark item={entry} />
          </div>
          <small>
            {entry.condition.readingOf}, {entry.condition.provenance.toLowerCase()} to now
          </small>
          <SlideWords item={entry} time={time} site={site} />
        </div>
      ))}
    </div>
  )
}
function SlideWords({ item, time, site }: { item: Live; time: number; site: TwinSite }) {
  const fails = failsAt(item.condition, item.series)
  return fails === null ? null : <small className="tw-slides">{failureWords(site, fails, time)}</small>
}
