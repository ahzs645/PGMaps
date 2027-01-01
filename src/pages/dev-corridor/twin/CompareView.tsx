import { useMemo, useState } from 'react'
import { valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import {
  branchWords,
  gainWords,
  highNow,
  outcomeOf,
  reachWords,
  runsWords,
  verdict,
  type Outcome,
  type Run,
} from './compare'
import { failsAt, hourOn } from './failure'
import { clock, formatReading, kindDetails, kindNames, onRecord, type TwinCondition } from './model'
import { Dot, Drill, OutlookChart, Section } from './parts'
import { ConditionChoice } from './SimulatePanel'
import { useTwin, type Branch } from './store'
import { whenWords } from './whatIf'

const none: [] = []

/** The outlook, branch A and branch B side by side: one chart, what each holds, and every condition of the place. */
export function CompareView({ shown }: { shown: TwinCondition }) {
  const { site, branches, branch, time, setTime, go } = useTwin()
  const [hover, setHover] = useState<number | null>(null)
  const [a, b] = [branches?.A ?? none, branches?.B ?? none]
  const runsOf = (items: typeof a) =>
    new Map<string, Run>(site.conditions.map((item) => [item.id, items.length ? item.simulate(items) : item]))
  /* eslint-disable react-hooks/exhaustive-deps -- `runsOf` reads only the place. */
  const inA = useMemo(() => runsOf(a), [site, a])
  const inB = useMemo(() => runsOf(b), [site, b])
  /* eslint-enable react-hooks/exhaustive-deps */
  const outcomes = useMemo(
    () =>
      new Map(
        site.conditions.map((item) => [
          item.id,
          [outcomeOf(item, item), outcomeOf(item, inA.get(item.id)!), outcomeOf(item, inB.get(item.id)!)] as const,
        ]),
      ),
    [site, inA, inB],
  )
  const [outlook, ownA, ownB] = outcomes.get(shown.id)!
  const [runA, runB] = [inA.get(shown.id)!, inB.get(shown.id)!]
  const first = shown.series[0][0]
  const last = shown.series[shown.series.length - 1][0]
  const at = hover ?? time
  const lines = [
    { name: 'Outlook', key: 'outlook', run: shown as Run },
    { name: 'Branch A', key: 'a', run: runA },
    { name: 'Branch B', key: 'b', run: runB },
  ]
  return (
    <>
      <Section title="Branches A and B">
        <ConditionChoice value={shown.id} />
        <div className="tw-verdict" role="status">
          <b>{verdict(site, shown, ownA, ownB, { A: a, B: b })}</b>
          {!onRecord(shown) && (
            <>
              <p>{branchWords(site, shown, 'Branch A', a, ownA, outlook)}</p>
              <p>{branchWords(site, shown, 'Branch B', b, ownB, outlook)}</p>
            </>
          )}
        </div>
        <div
          className="tw-abchart"
          onPointerMove={(event) => {
            const { left, width } = event.currentTarget.getBoundingClientRect()
            setHover(first + Math.min(1, Math.max(0, (event.clientX - left) / width)) * (last - first))
          }}
          onPointerLeave={() => setHover(null)}
        >
          <OutlookChart
            label={`${shown.name}, ${shown.readingOf}`}
            series={runA.series}
            seriesLabel="Branch A"
            compare={{ series: shown.series, label: 'Outlook' }}
            also={{ series: runB.series, label: 'Branch B' }}
            unit={shown.unit}
            formatValue={(value) => value.toFixed(shown.digits)}
            time={time}
            now={0}
            threshold={{ value: shown.rule.high, label: shown.thresholdLabel }}
            formatTime={(hour) => clock(site, hour)}
            onTimeChange={setTime}
            events={lines
              .map(({ name, run }) => ({ name, time: failsAt(shown, run.series) }))
              .filter((item): item is { name: string; time: number } => item.time !== null)
              // Slides at the same hour share a mark.
              .reduce<{ time: number; label: string }[]>((list, { name, time: fails }) => {
                const same = list.find((item) => item.time === fails)
                if (same) same.label = same.label.replace(':', ` and ${name.replace('Branch ', '')}:`)
                else list.push({ time: fails, label: `${name}: slides ${hourOn(site, fails, 0)}` })
                return list
              }, [])}
            height={150}
          />
        </div>
        <ul className="tw-ablegend" aria-label={`${shown.readingOf}, ${clock(site, at)}`}>
          {lines.map(({ name, key, run }) => (
            <li key={key} data-line={key}>
              <svg width="18" height="8" aria-hidden="true">
                <path d="M0 4H18" />
              </svg>
              {name} <b>{formatReading(shown, valueAt(run.series, at))}</b>
            </li>
          ))}
          <li>{clock(site, at)}</li>
        </ul>
      </Section>
      <Section title="What each branch holds">
        <div className="tw-abholds">
          {(
            [
              ['A', a],
              ['B', b],
            ] as [Branch, typeof a][]
          ).map(([id, items]) => (
            <div key={id}>
              <b>
                Branch {id}
                {branch === id && <small>on the map</small>}
              </b>
              {items.length ? (
                <ul>
                  {items.map((item) => (
                    <li key={item.id}>
                      {kindNames[item.kind]}
                      <small>{whenWords(site, item)}</small>
                      <small>{kindDetails[item.kind]}</small>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Nothing added. It is the plain outlook.</p>
              )}
            </div>
          ))}
        </div>
      </Section>
      <Section title="Every condition here" detail={`to ${clock(site, last)}`}>
        <table className="tw-abtable">
          <thead>
            <tr>
              <th scope="col">Outlook</th>
              <th scope="col">Branch A</th>
              <th scope="col">Branch B</th>
            </tr>
          </thead>
          {site.conditions.map((item) => (
            <Rows
              key={item.id}
              condition={item}
              outcomes={outcomes.get(item.id)!}
              chosen={item === shown}
              onOpen={() => go({ condition: item.id, mode: 'simulate' })}
            />
          ))}
        </table>
        <p className="tw-legend">
          The first hour of high risk, then how many of the varied runs pass that limit before the outlook ends.
        </p>
      </Section>
    </>
  )
}

function Rows({
  condition,
  outcomes,
  chosen,
  onOpen,
}: {
  condition: TwinCondition
  outcomes: readonly [Outcome, Outcome, Outcome]
  chosen: boolean
  onOpen: () => void
}) {
  const { site } = useTwin()
  const [outlook] = outcomes
  const cell = (own: Outcome) => (
    <>
      <b>
        {own.at !== null && <Dot level="high" />} {reachWords(site, own)}
      </b>
      {own.fails !== null && <small className="tw-slides">slides {hourOn(site, own.fails, -1e4)}</small>}
      {(own !== outlook || highNow(own)) && gainWords(own, outlook) && <small>{gainWords(own, outlook)}</small>}
      <small>{runsWords(own)}</small>
    </>
  )
  const text = (own: Outcome) => [reachWords(site, own), gainWords(own, outlook), runsWords(own), own.fails].join()
  const same = outcomes.every((own) => text(own) === text(outlook))
  return (
    <tbody data-chosen={chosen || undefined}>
      <tr>
        <th scope="rowgroup" colSpan={3}>
          <button type="button" onClick={onOpen} aria-current={chosen ? 'true' : undefined}>
            {condition.name} <Drill condition={condition} /> <small>{condition.place}</small>
          </button>
        </th>
      </tr>
      <tr>
        {onRecord(condition) ? (
          <td colSpan={3}>On record. Neither branch changes it.</td>
        ) : same ? (
          <td colSpan={3} className="is-same">
            {cell(outlook)} <small>the same in all three</small>
          </td>
        ) : (
          outcomes.map((own, i) => <td key={i}>{cell(own)}</td>)
        )}
      </tr>
    </tbody>
  )
}
