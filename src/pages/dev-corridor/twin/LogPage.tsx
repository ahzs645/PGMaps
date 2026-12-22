import { useMemo, useState } from 'react'
import { Download, Printer } from 'lucide-react'
import { missionAt } from '@pgmaps/geo-toolkit/calculations/mission-plan'
import { Button } from '@/components/ui/button'
import { PdfPages } from '@/components/ui/pdf-pages'
import { StyledSelect } from '@/components/ui/styled-select'
import { downloadBlob } from '@/lib/download'
import { clock, isDrill } from './model'
import { byRisk } from './Overview'
import { crossingText, Dot, Drill, readingText, Section } from './parts'
import { shiftPdf, wallDate, wallTime, type Handover } from './shiftLog'
import { missionOver, missionRunning, useTwin } from './store'

const kindWords = {
  decision: 'Decision',
  request: 'Request',
  reply: 'Reply',
  mission: 'Mission',
  field: 'Found on site',
  note: 'Note',
} as const

/** What was done this shift and what the next one takes over, to read here or print. */
export function LogPage() {
  const { twin, conditions, live, log, note, who, setWho, missions, runs, decisionOf, go, site: here } = useTwin()
  const [at, setAt] = useState('all')
  const [text, setText] = useState('')
  const [pdf, setPdf] = useState<Blob | null>(null)
  const [state, setState] = useState<'idle' | 'making' | 'failed'>('idle')
  const siteOf = (id: string) => twin.sites.find((item) => item.id === id)!
  const within = (id: string) => at === 'all' || at === id

  const open = conditions
    .filter((item) => within(item.site) && !['cleared', 'dismissed'].includes(decisionOf(item.id)))
    .map((item) => live(item, 0))
    .filter((item) => item.level !== 'low' || decisionOf(item.condition.id) !== 'open')
    .sort(byRisk)
  const out = missions.filter((item) => within(item.site) && !missionOver(item))
  const asked = conditions
    .filter((item) => within(item.site))
    .flatMap((item) =>
      (runs[item.id] ?? [])
        .filter((run) => run.step >= 0)
        .map((run) => ({ item, run, action: item.actions.find((action) => action.id === run.id)! })),
    )
    .filter(({ action }) => action)
  const entries = log.filter((entry) => within(entry.site))
  const handover = useMemo(
    (): Handover => ({
      who: who.trim(),
      place: at === 'all' ? 'All places' : `${siteOf(at).name}, ${siteOf(at).region}`,
      open: open.map((item) => ({
        what: `${item.condition.name}, ${item.condition.place}${isDrill(item.condition) ? ' (drill)' : ''}`,
        reading: `${readingText(item)} ${item.condition.readingOf}`,
        next: `${crossingText(item, 0, siteOf(item.condition.site)).title}, ${crossingText(item, 0, siteOf(item.condition.site)).detail}`,
        state: decisionOf(item.condition.id) === 'open' ? 'Not answered' : decisionOf(item.condition.id),
      })),
      out: out.map((item) => ({
        what: `${item.id}, ${item.title}, ${item.crew}`,
        when: clock(siteOf(item.site), item.start),
        state: missionRunning(item) ? (missionAt(item.phases, item.elapsed!).phase?.label ?? 'Out') : 'Planned',
      })),
      asked: asked.map(({ item, run, action }) => ({
        what: `${action.title}, ${item.place}`,
        to: action.team,
        state: action.steps[Math.min(run.step, action.steps.length - 1)],
      })),
      entries: entries.map((entry) => ({
        when: wallTime(entry.at),
        replay: clock(siteOf(entry.site), entry.time),
        who: entry.who,
        text: entry.text,
      })),
    }),
    // Built anew from the same store each render; only the button reads it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [who, at, log, missions, runs, decisionOf, live],
  )
  const make = () => {
    setState('making')
    shiftPdf(handover).then(
      (blob) => {
        setPdf(blob)
        setState('idle')
      },
      () => setState('failed'),
    )
  }
  const print = () => {
    if (!pdf) return
    const url = URL.createObjectURL(pdf)
    const frame = document.createElement('iframe')
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0'
    frame.onload = () => {
      frame.contentWindow?.focus()
      frame.contentWindow?.print()
    }
    frame.src = url
    document.body.append(frame)
    // The print window reads the file for as long as it is open.
    window.setTimeout(() => {
      frame.remove()
      URL.revokeObjectURL(url)
    }, 300_000)
  }
  return (
    <div className="tw-page tw-log">
      <div className="tw-logmain">
        <header className="tw-pagehead">
          <h1>Shift log</h1>
          <p>
            What you decide, send and note here is written down as it happens. It lasts until this tab is closed, so
            print it before you hand over.
          </p>
        </header>
        <div className="tw-form tw-logbar">
          <div className="tw-fields">
            <label>
              On shift
              <input
                value={who}
                maxLength={60}
                placeholder="Your name"
                onChange={(event) => setWho(event.target.value)}
              />
            </label>
            <label>
              Place
              <StyledSelect
                aria-label="Place"
                value={at}
                onValueChange={(value) => {
                  setAt(value)
                  setPdf(null)
                }}
              >
                <option value="all">All places</option>
                {twin.sites.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </StyledSelect>
            </label>
          </div>
        </div>
        <Section title="What was done" detail={`${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`}>
          <form
            className="tw-form tw-lognote"
            onSubmit={(event) => {
              event.preventDefault()
              if (!text.trim()) return
              note({ site: at === 'all' ? here.id : siteOf(at).id, time: 0, kind: 'note', text: text.trim() })
              setText('')
            }}
          >
            <input
              aria-label="Add a note"
              placeholder={`Add a note for ${at === 'all' ? here.name : siteOf(at).name}`}
              maxLength={300}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <Button size="sm" type="submit" variant="outline" disabled={!text.trim()}>
              Add
            </Button>
          </form>
          <ol className="tw-entries">
            {[...entries].reverse().map((entry) => (
              <li key={entry.id}>
                <time dateTime={entry.at} title={wallDate(entry.at)}>
                  {wallTime(entry.at)}
                </time>
                <div>
                  <b>{entry.text}</b>
                  <small>
                    {kindWords[entry.kind]}, {entry.who}. {siteOf(entry.site).name}, replay at{' '}
                    {clock(siteOf(entry.site), entry.time)}.
                  </small>
                </div>
                {(entry.mission || entry.condition) && (
                  <button
                    type="button"
                    className="tw-link"
                    onClick={() =>
                      entry.mission
                        ? go({ page: 'missions', mission: entry.mission })
                        : go({ page: 'control', condition: entry.condition, asset: null })
                    }
                  >
                    Open
                  </button>
                )}
              </li>
            ))}
            {!entries.length && (
              <li className="tw-empty">Nothing yet. Acknowledge a condition, send a mission or add a note.</li>
            )}
          </ol>
        </Section>
      </div>
      <aside className="tw-logside">
        <div className="tw-foot">
          <Button size="sm" onClick={make} disabled={state === 'making'}>
            {state === 'making' ? 'Making the PDF…' : pdf ? 'Make it again' : 'Make the handover sheet'}
          </Button>
          {pdf && (
            <>
              <Button size="sm" variant="outline" onClick={print}>
                <Printer size={13} /> Print
              </Button>
              <Button size="sm" variant="outline" onClick={() => downloadBlob(pdf, 'shift-log.pdf')}>
                <Download size={13} /> Download
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPdf(null)}>
                Close
              </Button>
            </>
          )}
        </div>
        {state === 'failed' && <p role="alert">The PDF could not be made. Try again.</p>}
        {pdf ? (
          <PdfPages source={pdf} title="Shift log" />
        ) : (
          <>
            <Section title="Still open" detail={String(open.length)}>
              <ul className="tw-list">
                {open.map((item) => (
                  <li key={item.condition.id}>
                    <button
                      type="button"
                      onClick={() => go({ page: 'control', condition: item.condition.id, asset: null })}
                    >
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
                        <small>
                          {decisionOf(item.condition.id) === 'open' ? 'not answered' : decisionOf(item.condition.id)}
                        </small>
                      </span>
                    </button>
                  </li>
                ))}
                {!open.length && <li className="tw-empty">Nothing is open.</li>}
              </ul>
            </Section>
            <Section title="Out or planned" detail={String(out.length)}>
              <ul className="tw-list">
                {out.map((item) => (
                  <li key={item.id}>
                    <button type="button" onClick={() => go({ page: 'missions', mission: item.id })}>
                      <span>
                        <b>{item.title}</b>
                        <small>
                          {item.id}, {item.crew}
                        </small>
                      </span>
                      <span className="tw-right">
                        <small>
                          {missionRunning(item)
                            ? `${Math.round(missionAt(item.phases, item.elapsed!).share * 100)}%`
                            : clock(siteOf(item.site), item.start, 'hour')}
                        </small>
                      </span>
                    </button>
                  </li>
                ))}
                {!out.length && <li className="tw-empty">Nobody is out.</li>}
              </ul>
            </Section>
            <Section title="Asked for" detail={String(asked.length)}>
              <ul className="tw-list">
                {asked.map(({ item, run, action }) => (
                  <li key={`${item.id}-${run.id}`} className="tw-do">
                    <span>
                      <b>{action.title}</b>
                      <small>
                        {action.team}, {item.place}
                      </small>
                    </span>
                    <span className="tw-pill">{action.steps[Math.min(run.step, action.steps.length - 1)]}</span>
                  </li>
                ))}
                {!asked.length && <li className="tw-empty">Nothing has been asked for.</li>}
              </ul>
            </Section>
          </>
        )}
      </aside>
    </div>
  )
}
