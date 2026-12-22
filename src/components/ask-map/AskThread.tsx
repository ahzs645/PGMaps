import { useEffect, useRef, useState } from 'react'
import {
  Brain,
  Check,
  ChevronDown,
  Layers,
  Loader,
  MapPin,
  Route,
  Search,
  SquareDashed,
  type LucideIcon,
} from 'lucide-react'
import type { Annotation, ReplyPart, ReplyStep, StepIcon } from '@/lib/askMap/types'
import type { Turn } from './useAskMap'

const ICONS: Record<StepIcon, LucideIcon> = {
  route: Route,
  area: SquareDashed,
  layers: Layers,
  search: Search,
  place: MapPin,
  think: Brain,
}
/** A step is on screen at least this long, however fast it went. */
const STEP_MS = 420

/** Text that changes by blurring out while the next blurs in over it. */
function SwapText({ text }: { text: string }) {
  const [shown, setShown] = useState({ text, before: '' })
  if (shown.text !== text) setShown({ text, before: shown.text })
  return (
    <span className="ask-swap">
      {shown.before && (
        <span key={`out-${shown.before}`} className="ask-swap-out" aria-hidden="true">
          {shown.before}
        </span>
      )}
      <span key={text} className="ask-swap-in">
        {text}
      </span>
    </span>
  )
}

/** The step to show now: each in turn, never faster than a person can read one. */
function useCurrentStep(steps: ReplyStep[]): number {
  const [index, setIndex] = useState(0)
  const since = useRef(0)
  useEffect(() => {
    since.current = performance.now()
  }, [index])
  useEffect(() => {
    if (index >= steps.length - 1) return
    const timer = setTimeout(() => setIndex(index + 1), Math.max(0, since.current + STEP_MS - performance.now()))
    return () => clearTimeout(timer)
  }, [index, steps.length])
  return Math.min(index, Math.max(0, steps.length - 1))
}

function RunningSteps({ steps }: { steps: ReplyStep[] }) {
  const index = useCurrentStep(steps)
  if (!steps.length) return <p className="ask-thinking">Thinking…</p>
  return (
    <div className="ask-steps text-muted-foreground">
      <Loader className="ask-spinner" aria-hidden="true" />
      <SwapText text={steps[index].label} />
      {index > 0 && <span className="ask-step-count">{index + 1} steps</span>}
    </div>
  )
}

function DoneSteps({ steps }: { steps: ReplyStep[] }) {
  if (!steps.length) return null
  if (steps.length === 1) {
    const Icon = ICONS[steps[0].icon]
    return (
      <div className="ask-steps text-muted-foreground">
        <Icon aria-hidden="true" />
        {steps[0].label}
      </div>
    )
  }
  return (
    <details className="ask-steps-list text-muted-foreground">
      <summary className="ask-steps">
        <Check aria-hidden="true" />
        {steps.length} steps
        <ChevronDown className="ask-steps-chevron" aria-hidden="true" />
      </summary>
      <ol>
        {steps.map(({ label, icon }, index) => {
          const Icon = ICONS[icon]
          return (
            <li key={index} className="ask-steps">
              <Icon aria-hidden="true" />
              {label}
            </li>
          )
        })}
      </ol>
    </details>
  )
}

interface Links {
  /** What is on the map now. A chip whose set has been replaced still reads, but points nowhere. */
  live: readonly Annotation[]
  highlighted: string | null
  onHighlight: (id: string | null) => void
  onSelect: (annotation: Annotation) => void
}

function Part({ part, own, links }: { part: ReplyPart; own: readonly Annotation[]; links: Links }) {
  if (part.href)
    return (
      <a href={part.href} target="_blank" rel="noreferrer" className="ask-link">
        {part.text}
      </a>
    )
  const annotation = part.ref && own.find(({ id }) => id === part.ref)
  if (!annotation) return part.text
  const live = links.live.includes(annotation)
  return (
    <button
      type="button"
      className="ask-chip"
      disabled={!live}
      data-lit={(live && links.highlighted === annotation.id) || undefined}
      style={{ '--ask-colour': annotation.colour } as React.CSSProperties}
      title={live ? `${part.text}: show on the map` : part.text}
      onPointerEnter={() => links.onHighlight(annotation.id)}
      onPointerLeave={() => links.onHighlight(null)}
      onFocus={() => links.onHighlight(annotation.id)}
      onBlur={() => links.onHighlight(null)}
      onClick={() => links.onSelect(annotation)}
    >
      <span className="ask-chip-letter">{annotation.letter}</span>
      {part.text}
    </button>
  )
}

function TurnView({ turn, links }: { turn: Turn; links: Links }) {
  const { reply } = turn
  const own = reply?.annotations ?? []
  const parts = (items: ReplyPart[]) =>
    items.map((part, index) => <Part key={index} part={part} own={own} links={links} />)
  return (
    <li className="ask-turn">
      <p className="ask-question bg-muted text-foreground">{turn.question}</p>
      {turn.status === 'running' ? <RunningSteps steps={turn.steps} /> : <DoneSteps steps={turn.steps} />}
      {turn.status === 'stopped' && <p className="ask-answer text-muted-foreground">Stopped.</p>}
      {turn.status === 'failed' && <p className="ask-answer">{turn.error}</p>}
      {turn.status === 'done' && reply && (
        <div className="ask-answer">
          {reply.blocks.map((block, index) =>
            block.type === 'text' ? (
              <p key={index}>{parts(block.parts)}</p>
            ) : (
              <ul key={index}>
                {block.items.map((item, row) => (
                  <li key={row}>{parts(item)}</li>
                ))}
              </ul>
            ),
          )}
          {reply.sources.length > 0 && (
            <p className="ask-sources text-muted-foreground">
              {reply.sources.map(({ label, href }) => (
                <a key={href} href={href} target="_blank" rel="noreferrer">
                  {label}
                </a>
              ))}
            </p>
          )}
        </div>
      )}
    </li>
  )
}

export function AskThread({ turns, links, children }: { turns: Turn[]; links: Links; children?: React.ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null)
  const last = turns[turns.length - 1]
  // Follow the conversation: the newest question to the top of the view when its answer is long, else all of it.
  useEffect(() => {
    const box = scroller.current
    const turn = box?.querySelector<HTMLElement>('.ask-turn:last-child')
    if (!box || !turn) return
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    box.scrollTo({
      top: Math.min(turn.offsetTop - 12, box.scrollHeight - box.clientHeight),
      behavior: smooth ? 'smooth' : 'instant',
    })
  }, [turns.length, last?.status, last?.steps.length])
  return (
    <div ref={scroller} className="ask-thread" tabIndex={0} role="log" aria-label="Conversation" aria-live="polite">
      <ol className="ask-turns">
        {turns.map((turn) => (
          <TurnView key={turn.id} turn={turn} links={links} />
        ))}
      </ol>
      {children}
    </div>
  )
}
