import { ArrowLeft } from 'lucide-react'
import { valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import { showsAt, widestAt } from './compare'
import { CompareView } from './CompareView'
import { failsAt, failureMark, failureWords, hourOn } from './failure'
import { FailureNote } from './FailureNote'
import { clock } from './model'
import { Dot, LevelBadge, likelihoodText, OutlookChart, readingText, Section } from './parts'
import { SlopeSection } from './SlopeSection'
import { useTwin } from './store'
import { chosenAt } from './whatIf'

/** The panel of a what-if: the branch in hand, or both beside the outlook. */
export function SimulatePanel() {
  const { site, condition, items, go, setDialog, comparing } = useTwin()
  const shown = chosenAt(site, condition)
  return (
    <>
      <div className="tw-top">
        <button type="button" className="tw-link" onClick={() => go({ mode: null })}>
          <ArrowLeft size={13} /> Leave simulation
        </button>
        <span className="tw-prov">Simulated</span>
      </div>
      {comparing ? <CompareView shown={shown} /> : <BranchView />}
      <footer className="tw-foot">
        <Button size="sm" onClick={() => setDialog({ kind: 'mission', condition: shown.id })}>
          New mission
        </Button>
        <Button size="sm" variant="outline" disabled={!items.length} onClick={() => setDialog({ kind: 'save' })}>
          Save
        </Button>
      </footer>
    </>
  )
}

/** Which condition of the place the panel answers for. */
export function ConditionChoice({ value }: { value: string }) {
  const { site, go } = useTwin()
  return (
    <StyledSelect
      aria-label="Condition to simulate"
      value={value}
      onValueChange={(id) => go({ condition: id, mode: 'simulate' })}
    >
      {site.conditions.map((item) => (
        <option key={item.id} value={item.id}>
          {item.name}, {item.place}
        </option>
      ))}
    </StyledSelect>
  )
}

function BranchView() {
  const { site, condition, items, branch, live, go, time, setTime } = useTwin()
  const shown = chosenAt(site, condition)
  const after = live(shown)
  const rows = site.conditions.map((item) => {
    const now = live(item)
    const from = valueAt(item.series, time)
    const same = Math.abs(from - now.value) < 0.5 * 10 ** -item.digits
    return { now, from, same, starts: items.length ? showsAt(item, simulatedRun(now), item) : null }
  })
  // Added at the hour on the clock, an event has done nothing yet: say when it does.
  const waiting = rows.filter(({ same, starts }) => same && starts !== null && starts > time)
  const first = rows.every(({ same }) => same)
    ? waiting.reduce<(typeof rows)[number] | null>((a, b) => (a && a.starts! <= b.starts! ? a : b), null)
    : null
  const widest = first && widestAt(simulatedRun(first.now), first.now.condition)
  return (
    <>
      <p>
        {items.length
          ? `${items.length} added to branch ${branch}. Every condition below is run again with ${items.length > 1 ? 'them' : 'it'}.`
          : 'This is the outlook alone. Add an event or work in the What if card to see how the condition answers.'}
      </p>
      {items.length > 0 && rows.every(({ same, starts }) => same && starts === null) && (
        <p className="tw-warn">Nothing here changes with what you added.</p>
      )}
      {first && widest !== null && (
        <div className="tw-waits" role="status">
          <p>
            Nothing has changed yet at {hourOn(site, time, time)}. The first change shows at{' '}
            {hourOn(site, first.starts!, time)}, in {first.now.condition.name}.
          </p>
          <Button size="sm" variant="outline" onClick={() => setTime(widest)}>
            Go to {hourOn(site, widest, time)}, where it is greatest
          </Button>
        </div>
      )}
      <Section title="Simulate">
        <ConditionChoice value={shown.id} />
        <div className="tw-hero">
          <strong>{readingText(after)}</strong>
          <span>{shown.readingOf}</span>
          <span className="tw-right">
            <LevelBadge level={after.level} /> {Math.round(after.likelihood * 100)}%{' '}
            {likelihoodText(after).toLowerCase()}
          </span>
        </div>
        <FailureNote item={after} />
        <OutlookChart
          label={`${shown.name}, simulated`}
          series={after.series}
          compare={items.length ? { series: shown.series, label: 'Outlook' } : undefined}
          seriesLabel={items.length ? 'Simulated' : 'Outlook'}
          unit={shown.unit}
          formatValue={(value) => value.toFixed(shown.digits)}
          time={time}
          now={0}
          threshold={{ value: shown.rule.high, label: shown.thresholdLabel }}
          formatTime={(at) => clock(site, at)}
          onTimeChange={setTime}
          events={failureMark(site, failsAt(shown, after.series))}
          height={112}
        />
      </Section>
      {shown.kind === 'slope' && <SlopeSection condition={shown} />}
      <Section title="Conditions" detail={`outlook → branch ${branch}, ${clock(site, time, 'hour')}`}>
        <ul className="tw-list">
          {rows.map(({ now, from, same, starts }) => {
            const fails = failsAt(now.condition, now.series)
            return (
              <li key={now.condition.id}>
                <button type="button" onClick={() => go({ condition: now.condition.id, mode: 'simulate' })}>
                  <Dot level={now.level} />
                  <span>
                    <b>{now.condition.name}</b>
                    <small>{now.condition.place}</small>
                    {fails !== null && <small className="tw-slides">{failureWords(site, fails, time)}</small>}
                  </span>
                  <span className="tw-right">
                    <b>
                      {!same && `${from.toFixed(now.condition.digits)} → `}
                      {readingText(now)}
                    </b>
                    {same && (
                      <small>
                        {starts !== null && starts > time ? `changes from ${hourOn(site, starts, time)}` : 'no change'}
                      </small>
                    )}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </Section>
    </>
  )
}
const simulatedRun = ({ series }: { series: Parameters<typeof showsAt>[1]['series'] }) => ({ series, members: [] })
