import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Check, Circle, Download, LoaderCircle, Share2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Map, MapMarker, MarkerContent } from '@/components/ui/map'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { PdfPages } from '@/components/ui/pdf-pages'
import { MapLineLayer } from '@/components/ui/map-layers'
import { downloadBlob } from '@/lib/download'
import { sendWords } from './actions'
import { answer } from './ask'
import { movedBy, plannedAt } from './whatIf'
import { workKinds, midSentence, clock, type Point, type TwinAction, type TwinCondition, type TwinSite } from './model'
import { digOf } from './land'
import { blanksOf, draftNotice, noticePdf } from './notice'
import { PaperChoice } from './PaperChoice'
import { paperColors } from './paper'
import { EvidencePair } from './Overview'
import {
  chanceText,
  ConditionIcon,
  Dot,
  LevelBadge,
  likelihoodNote,
  Meter,
  readingText,
  Section,
  Sources,
  OutlookChart,
} from './parts'
import { satelliteRelief } from './styles'
import { dayRain, reading } from './models'
import { useTwin, type ActionRun } from './store'
import { approvedPlan, WorkPlan } from './WorkPlan'

const states = (action: TwinAction, run: ActionRun | undefined) =>
  !run ? 'Not started' : run.step < 0 ? 'Draft' : action.steps[Math.min(run.step, action.steps.length - 1)]
const sentence = (word: string) => word[0].toUpperCase() + word.slice(1)
const finished = (action: TwinAction, run: ActionRun | undefined) => !!run && run.step >= action.steps.length - 1

export function SessionPage() {
  const { condition, twin, live, go, decide, decisionOf, runs, ask, time } = useTwin()
  const [extra, setExtra] = useState<{ key: string; list: { question: string; says: string }[] }>({ key: '', list: [] })
  const [text, setText] = useState('')
  const [shared, setShared] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const list = condition ? (runs[condition.id] ?? []) : []
  const asked = extra.key === condition?.id ? extra.list : []
  const count = list.length + asked.length
  useEffect(() => {
    if (count) end.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [count])
  if (!condition) return null
  const site = twin.sites.find((item) => item.id === condition.site)!
  const asset = twin.assets.find((item) => item.id === condition.asset)!
  const item = live(condition)
  const run = (id: string) => list.find((entry) => entry.id === id)
  const started = condition.actions.filter((action) => run(action.id))
  const allDone =
    started.length === condition.actions.length && condition.actions.every((action) => finished(action, run(action.id)))
  const question = (words: string) => {
    if (!words.trim()) return
    const reply = answer(words, twin.sites, twin.assets, site)
    setExtra({ key: condition.id, list: [...asked, { question: words, says: reply.error ?? reply.says }] })
    setText('')
  }
  const seen = [
    ['River distance', site.clearance ? 'mapped every 250 m' : null],
    ['Weather', `${site.stations.map((station) => station.name).join(', ')}`],
    ['Rain in 24 h', `${reading(dayRain(site.stations[0]), 0).toFixed(0)} mm`],
    [
      'Runs behind the likelihood',
      condition.members.length ? String(condition.members.length) : 'on record, not modelled',
    ],
  ].filter((row): row is [string, string] => row[1] !== null)
  return (
    <div className="tw-page tw-session">
      <header className="tw-sessionhead">
        <button type="button" className="tw-link" onClick={() => go({ page: 'control' })}>
          <ArrowLeft size={13} /> Overview
        </button>
        <b>
          <ConditionIcon kind={condition.kind} /> {condition.name}
        </b>
        <span>
          {decisionOf(condition.id) === 'open' ? (
            <Button size="xs" variant="ghost" onClick={() => decide(condition.id, 'acknowledged')}>
              Acknowledge
            </Button>
          ) : (
            <span className="tw-ok">
              <Check size={12} /> {sentence(decisionOf(condition.id))}
            </span>
          )}
          <Button size="xs" variant="outline" onClick={() => go({ page: 'control', mode: 'simulate' })}>
            Simulate
          </Button>
          <Button
            size="xs"
            variant="outline"
            onClick={() => {
              void navigator.clipboard?.writeText(window.location.href).then(() => setShared(true))
            }}
          >
            <Share2 size={12} /> {shared ? 'Link copied' : 'Share session'}
          </Button>
        </span>
      </header>
      <div className="tw-sessionmain">
        <SiteView condition={condition} site={site} onBack={() => go({ page: 'control' })} />
        <h1>
          {condition.name}, {condition.place}
        </h1>
        <p className="tw-says">{condition.about}</p>
        {condition.evidence && (
          <Section title="Evidence">
            <EvidencePair condition={condition} />
          </Section>
        )}
        <Section title="Suggested actions" detail="responses here are simulated">
          <ul className="tw-actions">
            {condition.actions.map((action) => (
              <li key={action.id}>
                <span>
                  <b>{action.title}</b>
                  <small>{action.detail}</small>
                </span>
                {run(action.id) ? (
                  <span className="tw-ok">
                    {finished(action, run(action.id)) && <Check size={12} />} {states(action, run(action.id))}
                  </span>
                ) : (
                  <Button size="xs" variant="outline" onClick={() => ask(condition.id, action.id)}>
                    {action.verb}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Section>
        {list.map((entry) => {
          const action = condition.actions.find((other) => other.id === entry.id)!
          return (
            <Exchange
              key={entry.id}
              action={action}
              run={entry}
              condition={condition}
              site={site}
              onPreview={() => setPreview(action.id)}
            />
          )
        })}
        {asked.map((entry, i) => (
          <div key={i} className="tw-exchange">
            <p className="tw-bubble">{entry.question}</p>
            <p className="tw-says">{entry.says}</p>
          </div>
        ))}
        {allDone && (
          <p className="tw-says">
            All of it is done.{' '}
            {condition.recorded
              ? 'Watch the reading against the outlook as the next hours come in.'
              : 'The next satellite pass will show whether the ground has changed again.'}
          </p>
        )}
        <div ref={end} />
        <div className="tw-follow">
          {[`Why is ${midSentence(condition.name)} raised?`, 'What needs my attention?', 'When does it get worse?'].map(
            (words) => (
              <button
                key={words}
                type="button"
                onClick={() =>
                  question(
                    words === 'When does it get worse?'
                      ? `watch ${condition.metric} at '${site.id}' ${condition.rule.direction} ${condition.rule.high}`
                      : words,
                  )
                }
              >
                {words}
              </button>
            ),
          )}
        </div>
        <form
          className="tw-ask"
          onSubmit={(event) => {
            event.preventDefault()
            question(text)
          }}
        >
          <textarea
            rows={1}
            aria-label="Ask about this condition"
            placeholder="Ask about this condition"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                question(text)
              }
            }}
          />
        </form>
      </div>
      <aside className="tw-sessionside">
        {preview ? (
          <NoticePreview
            condition={condition}
            site={site}
            asset={asset.name}
            onClose={() => setPreview(null)}
            action={preview}
          />
        ) : (
          <>
            {started.length > 0 && (
              <Section title="Running now">
                {started.map((action) => (
                  <Tracker key={action.id} action={action} run={run(action.id)!} />
                ))}
              </Section>
            )}
            <Section title="This condition">
              <ul className="tw-tiles">
                <li>
                  <span>{condition.readingOf}</span>
                  <strong>{readingText(item)}</strong>
                </li>
                <li>
                  <span>{likelihoodNote(item)}</span>
                  <strong>{chanceText(item)}</strong>
                </li>
                <li>
                  <span>Level, {clock(site, time, 'full')}</span>
                  <LevelBadge level={item.level} />
                </li>
              </ul>
              <OutlookChart
                label={condition.readingOf}
                series={item.series}
                unit={condition.unit}
                formatValue={(value) => value.toFixed(condition.digits)}
                time={time}
                now={0}
                threshold={{ value: condition.rule.high, label: condition.thresholdLabel }}
                formatTime={(at) => clock(site, at)}
              />
            </Section>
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
            <Section title="What the twin sees">
              <dl className="tw-facts">
                {seen.map(([name, value]) => (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </Section>
            {started.length > 0 && (
              <Section title="Assets and teams">
                <ul className="tw-list">
                  <li className="tw-do">
                    <span>
                      <Dot level={item.level} /> {asset.name}
                    </span>
                    <span className="tw-pill">{item.level === 'high' ? 'At risk' : 'Watched'}</span>
                  </li>
                  {started.map((action) => (
                    <li key={action.id} className="tw-do">
                      <span>{action.team}</span>
                      <span className="tw-pill">{states(action, run(action.id))}</span>
                    </li>
                  ))}
                </ul>
              </Section>
            )}
            <Sources list={condition.sources} />
          </>
        )}
      </aside>
    </div>
  )
}

function SiteView({ condition, site, onBack }: { condition: TwinCondition; site: TwinSite; onBack: () => void }) {
  const lines = useMemo(
    (): GeoJSON.FeatureCollection => ({
      type: 'FeatureCollection',
      features: site.lines.map((line) => ({
        type: 'Feature',
        properties: { kind: line.kind },
        geometry: { type: 'LineString', coordinates: line.path },
      })),
    }),
    [site],
  )
  const [lng, lat]: Point = condition.point
  const wide = ['fire', 'fuel', 'wind', 'rain', 'river'].includes(condition.kind)
  return (
    <div className="tw-siteview">
      <Map
        key={condition.id}
        center={condition.point}
        zoom={wide ? 12 : 14.8}
        pitch={48}
        bearing={site.bearing}
        controls={null}
        showLoadingOverlay={false}
        interactive={false}
        styles={satelliteRelief}
        theme="dark"
      >
        <MapLineLayer
          data={lines}
          sourceKey="lines"
          color={['case', ['==', ['get', 'kind'], 'pipe'], '#ffc4d8', '#fff6de'] as never}
          width={2.2}
          interactive={false}
        />
        <MapMarker longitude={lng} latitude={lat}>
          <MarkerContent className="tw-reticle">
            <i />
            <span>{condition.name.toUpperCase()}</span>
          </MarkerContent>
        </MapMarker>
      </Map>
      <code>
        {lat.toFixed(4)}, {lng.toFixed(4)}
      </code>
      <button type="button" onClick={onBack}>
        Back to map
      </button>
    </div>
  )
}

/** What was asked, what was looked up, and the card that came of it. */
function Exchange({
  action,
  run,
  condition,
  site,
  onPreview,
}: {
  action: TwinAction
  run: ActionRun
  condition: TwinCondition
  site: TwinSite
  onPreview: () => void
}) {
  const { send, go, intervene, setDialog, setTime } = useTwin()
  // The checks tick by one at a time, once, the first time the action is asked for.
  const [shown, setShown] = useState(
    run.step >= 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches ? action.checks.length : 0,
  )
  useEffect(() => {
    if (shown >= action.checks.length) return
    const wait = window.setTimeout(() => setShown(shown + 1), 520)
    return () => window.clearTimeout(wait)
  }, [shown, action.checks.length])
  const ready = shown >= action.checks.length
  const card = useRef<HTMLDivElement>(null)
  const fresh = useRef(!ready)
  useEffect(() => {
    if (ready && fresh.current) card.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [ready])
  const state = states(action, run)
  const done = finished(action, run)
  // The work that changes this condition in the model. Some have none: nothing can be tried on a report.
  const work = workKinds.find((kind) => movedBy(site, kind).includes(condition))
  return (
    <div className="tw-exchange">
      <p className="tw-bubble">{action.ask}</p>
      <ul className="tw-checks">
        {action.checks.map((check, i) => (
          <li key={check} className={i < shown ? 'is-on' : ''} hidden={i > shown}>
            {i < shown ? <Check size={12} /> : <LoaderCircle size={12} className="tw-spin" />} {check}
          </li>
        ))}
      </ul>
      {ready && (
        <div ref={card} className="tw-card tw-draft">
          <header>
            <b>{action.draft.title}</b>
            <span className="tw-pill">{state}</span>
          </header>
          {action.kind === 'plan' && <WorkPlan condition={condition} site={site} />}
          <ul>
            {action.draft.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <footer className="tw-foot">
            {action.kind === 'notice' && (
              <Button size="xs" variant="outline" onClick={onPreview}>
                Review PDF
              </Button>
            )}
            {run.step < 0 && (
              <Button size="xs" onClick={() => send(condition.id, action.id)}>
                {sendWords(action, condition.kind)}
              </Button>
            )}
            {action.kind === 'plan' && (
              <>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() =>
                    setDialog({
                      kind: 'mission',
                      condition: condition.id,
                      mission: 'crew',
                      plan: approvedPlan(condition, site),
                    })
                  }
                >
                  New mission
                </Button>
                {work && (
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      const { start, onSite } = approvedPlan(condition, site)
                      const at = plannedAt(work, start, onSite / 60)
                      setTime(start + onSite / 60)
                      go({ page: 'control', mode: 'simulate' })
                      intervene(work, { at, hours: onSite / 60 })
                    }}
                  >
                    Simulate it
                  </Button>
                )}
              </>
            )}
          </footer>
        </div>
      )}
      {done && (
        <p className="tw-says">
          <span className="tw-prov">Simulated reply</span> {action.team}: {action.result}
        </p>
      )}
    </div>
  )
}

function Tracker({ action, run }: { action: TwinAction; run: ActionRun }) {
  const last = action.steps.length - 1
  const at = Math.min(run.step, last)
  return (
    <div className="tw-tracker">
      <header>
        <b>{action.title}</b>
        <span className="tw-pill">{states(action, run)}</span>
      </header>
      <i
        role="progressbar"
        aria-label={action.title}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={Math.max(0, at)}
      >
        <i style={{ width: `${(Math.max(0, at) / last) * 100}%` }} />
      </i>
      <ol>
        {action.steps.map((step, i) => (
          <li key={step} className={i <= at ? 'is-on' : ''}>
            {i <= at ? <Check size={11} /> : <Circle size={9} />} {step}
            {run.log[i] !== undefined && <small>+{run.log[i]} s</small>}
          </li>
        ))}
      </ol>
    </div>
  )
}

function NoticePreview({
  condition,
  site,
  asset,
  action,
  onClose,
}: {
  condition: TwinCondition
  site: TwinSite
  asset: string
  action: string
  onClose: () => void
}) {
  const { send, runs, twin, paper } = useTwin()
  const [notice, setNotice] = useState(() => draftNotice(condition, site, asset, digOf(twin.digs, condition)))
  const [editing, setEditing] = useState(false)
  const [part, setPart] = useState<'letter' | 'legal'>('letter')
  const [pdf, setPdf] = useState<Blob | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (editing) return
    let current = true
    noticePdf(notice, condition, site, paper, part).then(
      (blob) => current && setPdf(blob),
      () => current && setFailed(true),
    )
    return () => {
      current = false
    }
  }, [notice, condition, site, editing, paper, part])
  const run = runs[condition.id]?.find((item) => item.id === action)
  return (
    <div className="tw-notice">
      <div className="tw-top">
        <b>{notice.title}</b>
        <button type="button" className="tw-link" aria-label="Close preview" onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <div className="tw-foot">
        {run && run.step < 0 ? (
          <Button size="xs" onClick={() => send(condition.id, action)}>
            {condition.kind === 'digging' ? 'Send to legal' : 'Send'}
          </Button>
        ) : (
          <span className="tw-ok">
            <Check size={12} /> {condition.kind === 'digging' ? 'With legal' : 'Sent'}
          </span>
        )}
        <Button size="xs" variant="outline" aria-pressed={editing} onClick={() => setEditing(!editing)}>
          {editing ? 'Done editing' : 'Edit'}
        </Button>
        <Button
          size="xs"
          variant="outline"
          disabled={!pdf || editing}
          onClick={() => pdf && downloadBlob(pdf, part === 'legal' ? 'land-list-for-legal.pdf' : 'notice.pdf')}
        >
          <Download size={12} /> Download
        </Button>
        <PaperChoice />
      </div>
      {notice.enclosure && !editing && (
        <SegmentedControl<'letter' | 'legal'>
          label="Which file"
          size="sm"
          value={part}
          options={[
            { value: 'letter', label: 'The letter' },
            { value: 'legal', label: 'Land list, for legal only' },
          ]}
          onChange={setPart}
        />
      )}
      {part === 'letter' && blanksOf(notice).length > 0 && (
        <p className="tw-warn">
          {blanksOf(notice).length} still to fill in:{' '}
          {blanksOf(notice)
            .map((blank) => blank.slice(1, -1).replace(/\.$/, ''))
            .join('; ')}
          .
        </p>
      )}
      {editing ? (
        <div className="tw-form">
          <label>
            To
            <input value={notice.to} onChange={(event) => setNotice({ ...notice, to: event.target.value })} />
          </label>
          {notice.clauses.map((clause, i) => (
            <label key={clause.heading}>
              {i + 1}. {clause.heading}
              <textarea
                rows={4}
                value={clause.text}
                onChange={(event) =>
                  setNotice({
                    ...notice,
                    clauses: notice.clauses.map((other, j) =>
                      j === i ? { ...other, text: event.target.value } : other,
                    ),
                  })
                }
              />
            </label>
          ))}
        </div>
      ) : failed ? (
        <p role="alert">The PDF could not be made. The text is under Edit.</p>
      ) : pdf ? (
        <PdfPages source={pdf} title={notice.title} resetKey={`${notice.title} ${part}`} paper={paperColors[paper]} />
      ) : (
        <p role="status">Making the PDF…</p>
      )}
    </div>
  )
}
