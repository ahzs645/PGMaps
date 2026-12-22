import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Copy, Play, SquareTerminal } from 'lucide-react'
import { ArcGauge } from '@pgmaps/geo-toolkit/ui/arc-gauge'
import { OutlookChart } from '@pgmaps/geo-toolkit/ui/outlook-chart'
import { Button } from '@/components/ui/button'
import { answer, questions, type Answer } from './ask'
import { clock, type TwinSite } from './model'
import { useTwin } from './store'

export function AskPage() {
  const { site, twin } = useTwin()
  const [talk, setTalk] = useState<{ site: string; answers: Answer[] }>({ site: site.id, answers: [] })
  const answers = talk.site === site.id ? talk.answers : []
  const [text, setText] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const ask = (question: string) => {
    if (!question.trim()) return
    const next = answer(question, twin.sites, twin.assets, site)
    setTalk({ site: site.id, answers: [...answers, next] })
    setText('')
  }
  useEffect(() => {
    if (answers.length) end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [answers.length])
  const box = (
    <form
      className="tw-ask"
      onSubmit={(event) => {
        event.preventDefault()
        ask(text)
      }}
    >
      <textarea
        ref={input}
        rows={1}
        aria-label="Ask the twin"
        placeholder={`Ask about ${site.name}`}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            ask(text)
          }
        }}
      />
      <button type="submit" aria-label="Send" disabled={!text.trim()}>
        <ArrowUp size={16} />
      </button>
    </form>
  )
  if (!answers.length)
    return (
      <div className="tw-page tw-askpage is-empty">
        <h1>Ask the twin anything about {site.name}.</h1>
        {box}
        <ul className="tw-questions">
          {questions(site).map((question) => (
            <li key={question}>
              <button type="button" onClick={() => ask(question)}>
                {question}
              </button>
            </li>
          ))}
        </ul>
        <p className="tw-muted">
          Answers come from matching your words to this replay's readings. No language model is used, and every answer
          shows what was run.
        </p>
      </div>
    )
  return (
    <div className="tw-page tw-askpage">
      <header className="tw-pagehead">
        <p className="tw-muted">
          {site.name}, {clock(site, 0)}
        </p>
        <Button size="xs" variant="outline" onClick={() => setTalk({ site: site.id, answers: [] })}>
          New conversation
        </Button>
      </header>
      <div className="tw-talk" aria-live="polite">
        {answers.map((item) => (
          <AnswerCard
            key={item.id}
            item={item}
            site={site}
            onAsk={ask}
            onEdit={(statement) => {
              setText(statement)
              input.current?.focus()
            }}
          />
        ))}
        <div ref={end} />
      </div>
      {box}
    </div>
  )
}

function AnswerCard({
  item,
  site,
  onAsk,
  onEdit,
}: {
  item: Answer
  site: TwinSite
  onAsk: (text: string) => void
  onEdit: (text: string) => void
}) {
  const [copied, setCopied] = useState(false)
  return (
    <article>
      <p className="tw-bubble">{item.question}</p>
      {item.statement && (
        <div className="tw-code">
          <code>{item.statement}</code>
          <span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(item.statement).then(() => setCopied(true))
              }}
            >
              <Copy size={11} /> {copied ? 'Copied' : 'Copy'}
            </button>
            <button type="button" onClick={() => onAsk(item.statement)}>
              <Play size={11} /> Run again
            </button>
            <button type="button" onClick={() => onEdit(item.statement)}>
              <SquareTerminal size={11} /> Edit
            </button>
          </span>
        </div>
      )}
      {item.error ? <p role="alert">{item.error}</p> : <p className="tw-says">{item.says}</p>}
      {item.gauges.length > 0 && (
        <div className="tw-gauges">
          {item.gauges.map((gauge) => (
            <figure key={gauge.label}>
              <ArcGauge
                label={gauge.label}
                value={gauge.value}
                min={gauge.min}
                max={gauge.max}
                display={gauge.value.toFixed(gauge.digits)}
                unit={gauge.unit}
                threshold={gauge.threshold}
              />
              <figcaption>{gauge.label}</figcaption>
            </figure>
          ))}
        </div>
      )}
      {item.charts.map((chart) => (
        <figure key={chart.label} className="tw-chart">
          <figcaption>
            {chart.label}
            {chart.unit && `, ${chart.unit}`}
          </figcaption>
          <OutlookChart
            label={chart.label}
            series={chart.series}
            unit={chart.unit}
            formatValue={(value) => value.toFixed(chart.digits)}
            time={chart.time}
            now={0}
            threshold={chart.threshold}
            formatTime={(time) => clock(site, time)}
            height={170}
          />
        </figure>
      ))}
      {item.rows.length > 0 && (
        <ul className="tw-rows">
          {item.rows.map((row) => (
            <li key={row.name}>
              <span>{row.name}</span>
              <b>{row.value}</b>
              <small>{row.note}</small>
            </li>
          ))}
        </ul>
      )}
      {item.provenance && (
        <p className="tw-muted">
          {item.provenance}. Ran in {Math.max(1, Math.round(item.took))} ms.
        </p>
      )}
      <div className="tw-follow">
        {item.follow.map((question) => (
          <button key={question} type="button" onClick={() => onAsk(question)}>
            {question}
          </button>
        ))}
      </div>
    </article>
  )
}
