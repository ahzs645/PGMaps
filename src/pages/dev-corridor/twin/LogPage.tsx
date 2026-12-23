import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, FileText, Printer, X } from 'lucide-react'
import { missionAt } from '@pgmaps/geo-toolkit/calculations/mission-plan'
import { Button } from '@/components/ui/button'
import { PdfPages } from '@/components/ui/pdf-pages'
import { StyledSelect } from '@/components/ui/styled-select'
import { downloadBlob } from '@/lib/download'
import { clock, isDrill } from './model'
import { byRisk } from './Overview'
import { crossingText, Dot, Drill, readingText, Section } from './parts'
import { PaperChoice } from './PaperChoice'
import { paperColors, type Paper } from './paper'
import { shiftPdf, wallDate, wallTime, type Handover } from './shiftLog'
import { clearedWords } from './missionForm'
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
  const {
    twin,
    conditions,
    live,
    log,
    note,
    who,
    setWho,
    missions,
    runs,
    decisionOf,
    decidedBy,
    go,
    site: here,
    paper,
  } = useTwin()
  const [at, setAt] = useState('all')
  const [text, setText] = useState('')
  /** Whether the sheet is open, and the last one made with what it was made from. */
  const [sheet, setSheet] = useState(false)
  const [made, setMade] = useState<{ blob: Blob; of: string; paper: Paper } | null>(null)
  const [failed, setFailed] = useState(false)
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
  /** Where a condition stands, and who put it there: a survey's return is not a person's decision. */
  const stands = (id: string) => {
    const decision = decisionOf(id)
    if (decision === 'open') return 'Not answered'
    const by = decidedBy(id)
    const words = decision.charAt(0).toUpperCase() + decision.slice(1)
    if (by) return `${words} by ${by.who}, ${wallTime(by.at)}`
    const looked = missions.find((item) => item.condition === id && !item.stopped)
    return looked ? `${looked.id} ${missionOver(looked) ? 'has looked' : 'is on it'}` : words
  }
  const entries = log.filter((entry) => within(entry.site))
  const handover = useMemo(
    (): Handover => ({
      who: who.trim(),
      place: at === 'all' ? 'All places' : `${siteOf(at).name}, ${siteOf(at).region}`,
      open: open.map((item) => ({
        what: `${item.condition.name}, ${item.condition.place}${isDrill(item.condition) ? ' (drill)' : ''}`,
        level: item.level,
        reading: `${readingText(item)} ${item.condition.readingOf}`,
        next: `${crossingText(item, 0, siteOf(item.condition.site)).title}, ${crossingText(item, 0, siteOf(item.condition.site)).detail}`,
        state: stands(item.condition.id),
      })),
      out: out.map((item) => ({
        what: `${item.id}, ${item.title}, ${item.crew}. Lead: ${item.lead}.${item.notes ? ` ${item.notes}` : ''}${clearedWords(item.clearance)}`,
        when: `${clock(siteOf(item.site), item.start, 'date')}, ${clock(siteOf(item.site), item.start, 'hour')}`,
        state: missionRunning(item) ? (missionAt(item.phases, item.elapsed!).phase?.label ?? 'Out') : 'Planned',
      })),
      asked: asked.map(({ item, run, action }) => ({
        what: `${action.title}, ${item.place}`,
        to: action.team,
        state: action.steps[Math.min(run.step, action.steps.length - 1)],
      })),
      entries: entries.map((entry) => ({
        when: wallTime(entry.at),
        place: siteOf(entry.site).name,
        who: entry.who,
        text: entry.text,
      })),
      days: twin.sites.filter((item) => within(item.id)).map((item) => `${item.name} on ${clock(item, 0, 'date')}`),
    }),
    // Built anew from the same store each render; only the button reads it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [who, at, log, missions, runs, decisionOf, live],
  )
  // A mission moving on is not a change; anything else makes the sheet out of date.
  const now = JSON.stringify({ ...handover, out: handover.out.map(({ what, when }) => [what, when]) })
  const wanted = useRef('')
  // The sheet is made when it is opened and when the page colour changes; new entries wait for Update, so what a
  // person is reading does not change under them.
  const make = (on: Paper) => {
    setFailed(false)
    const key = `${on} ${at}`
    shiftPdf(handover, on).then(
      // A slower sheet asked for earlier must not land on top of the one now wanted.
      (blob) => wanted.current === key && setMade({ blob, of: now, paper: on }),
      () => wanted.current === key && setFailed(true),
    )
  }
  useEffect(() => {
    if (!sheet || wanted.current === `${paper} ${at}`) return
    wanted.current = `${paper} ${at}`
    make(paper)
  })
  const pdf = made?.blob
  const stale = !!made && made.of !== now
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
    <div className={`tw-page tw-log${sheet ? ' has-sheet' : ''}`}>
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
              <StyledSelect aria-label="Place" value={at} onValueChange={setAt}>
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
                    {kindWords[entry.kind]}, {entry.who}. {siteOf(entry.site).name}.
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
              <li className="tw-empty">
                <FileText size={18} strokeWidth={1.4} aria-hidden />
                <b>Nothing logged yet</b>
                <span>
                  What you acknowledge, send or schedule shows up here by itself. You can also add a note above.
                </span>
              </li>
            )}
          </ol>
        </Section>
      </div>
      <aside className="tw-logside">
        <header className="tw-sheethead">
          <h2>Handover sheet</h2>
          {sheet ? (
            <button
              type="button"
              className="tw-link"
              aria-label="Close the sheet"
              onClick={() => {
                setSheet(false)
                setMade(null)
                wanted.current = ''
              }}
            >
              <X size={15} />
            </button>
          ) : (
            <Button size="sm" onClick={() => setSheet(true)}>
              Make the sheet
            </Button>
          )}
        </header>
        {sheet && (
          <div className="tw-foot">
            <PaperChoice />
            <span className="tw-grow" />
            <Button size="sm" variant="outline" disabled={!pdf || stale} onClick={print}>
              <Printer size={13} /> Print
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!pdf || stale}
              onClick={() => pdf && downloadBlob(pdf, 'shift-log.pdf')}
            >
              <Download size={13} /> Download
            </Button>
          </div>
        )}
        {sheet && stale && (
          <p className="tw-warn tw-stale" role="status">
            <span>Something changed since this sheet was made.</span>
            <Button size="sm" onClick={() => make(paper)}>
              Update
            </Button>
          </p>
        )}
        {failed && <p role="alert">The PDF could not be made. Try again.</p>}
        {sheet && pdf ? (
          <PdfPages source={pdf} title="Shift log" resetKey="shift-log" paper={paperColors[made.paper]} />
        ) : sheet ? (
          !failed && (
            <div className="tw-making" role="status">
              Making the sheet…
            </div>
          )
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
