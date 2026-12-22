import { useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { StyledSelect } from '@/components/ui/form-field'
import { TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { useElementSize } from '@/hooks/useElementSize'
import { decisionSpine } from '@/lib/legal/decisionSpine'
import { ACTION_KIND } from '@/lib/legal/review/wording'
import { exceptionKey, loadRuleQuotes, quotesFor, type RuleQuotesFile } from '@/lib/legal/ruleQuotes'
import type { Fact, Pack, Scalar } from '../../../packages/legal-rules/src/contract'
import { DecisionSpine, type SpinePick } from './DecisionSpine'
import { ProvisionLink, ProvisionText } from './ProvisionPreview'

/** What a map read would answer, by fact id, with what it rests on (`suggestedAnswers`). */
export type FlowchartSuggestions = Record<string, { value: Scalar; evidence: string }>

/** One provision with a flow worth drawing. */
export interface FlowChart {
  id: string
  pack: Pack
  label: string
  rules: string[]
  /** Its rules still waiting on an answer. */
  waiting: number
}

/** The SVG with its computed colours written in, so it reads the same outside the page. */
function standaloneSvg(svg: SVGSVGElement) {
  const copy = svg.cloneNode(true) as SVGSVGElement
  const from = svg.querySelectorAll('*')
  const to = copy.querySelectorAll('*')
  const props = [
    'fill',
    'stroke',
    'stroke-width',
    'stroke-dasharray',
    'opacity',
    'font-family',
    'font-size',
    'font-weight',
  ]
  from.forEach((el, i) => {
    const style = getComputedStyle(el)
    ;(to[i] as Element).setAttribute('style', props.map((p) => `${p}:${style.getPropertyValue(p)}`).join(';'))
    ;(to[i] as Element).removeAttribute('class')
  })
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  return `<?xml version="1.0" encoding="UTF-8"?>\n${copy.outerHTML}`
}

/** A rule picked on the drawing: what it finds, its exceptions and the text it rests on. */
function RuleDetail({
  pack,
  rule,
  quotes,
}: {
  pack: Pack
  rule: Pack['rules'][number]
  quotes: RuleQuotesFile | null
}) {
  const source = pack.sources.find((s) => s.id === rule.source)!
  return (
    <div className="space-y-3 text-sm">
      <div className="space-y-1">
        <p className="font-medium">{rule.title}</p>
        <p className="text-xs">{rule.finding}</p>
        {rule.actions.map((a, i) => (
          <p key={i} className="text-xs">
            <span className="font-medium">{ACTION_KIND[a.kind]}:</span> {a.description}
          </p>
        ))}
      </div>
      {rule.exceptions?.length ? (
        <div className="space-y-1 text-xs" data-testid="rule-exceptions">
          <p className="font-medium">Exceptions the law makes</p>
          <ul className="space-y-1">
            {rule.exceptions.map((x) => {
              const from = pack.sources.find((s) => s.id === x.source)!
              return (
                <li key={x.id}>
                  {x.label}{' '}
                  <span className="text-muted-foreground">
                    · {x.kind === 'decision' ? `decided by ${x.decidedBy}` : 'holds by law'} ·{' '}
                  </span>
                  <ProvisionLink
                    citation={{
                      sourceUrl: from.url,
                      sourceTitle: from.title,
                      provision: x.provision,
                      rule: { pack: pack.id, id: exceptionKey(rule.id, x.id), version: pack.version },
                    }}
                  />
                </li>
              )
            })}
          </ul>
          <p className="text-muted-foreground">
            A reviewer claims one on the finding, with a rationale and evidence; the finding stays raised.
          </p>
        </div>
      ) : null}
      <ProvisionText
        citation={{
          sourceUrl: source.url,
          sourceTitle: source.title,
          provision: rule.provision,
          quotes: quotesFor(quotes, pack.id, rule.id, pack.version).map((q) => q.quote),
        }}
      />
    </div>
  )
}

/**
 * The flow in its box. It mounts with the window's content, so the box is measured when there is one to measure. The
 * line grows as it is answered: the question it stops at is kept in view.
 */
function FlowBox({ stopId, ...flow }: Omit<ComponentProps<typeof DecisionSpine>, 'width'> & { stopId: string }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const { width } = useElementSize(boxRef, { box: 'content' })
  const { svgRef } = flow
  useEffect(() => {
    const box = boxRef.current
    const stop = Number(svgRef.current?.dataset.stopY)
    if (box && stop) box.scrollTop = Math.max(0, stop - box.clientHeight / 3)
  }, [stopId, width, svgRef])
  return (
    <div
      ref={boxRef}
      className="min-w-0 overflow-x-hidden rounded-md border border-border bg-background p-3 lg:overflow-y-auto"
      data-testid="decision-flowchart"
    >
      {width > 0 && <DecisionSpine {...flow} width={Math.floor(Math.min(width, 760))} />}
    </div>
  )
}

export interface DecisionFlowchartProps {
  answers: Record<string, Scalar | null>
  /** Where an answer that is not the reviewer's own came from, by fact id: measured, or following from another. */
  notes: Readonly<Record<string, string>>
  suggested?: FlowchartSuggestions
  /** Every provision of the review with a flow, in the review's order, and the one shown. */
  charts: readonly FlowChart[]
  chart: FlowChart
  onChart: (id: string) => void
  /** Gives a question an answer, as its control does. */
  onAnswer: (fact: Fact, value: Scalar) => void
  /** The review's own control for a question of this release. */
  question: (fact: Fact) => ReactNode
  onClose: () => void
}

const NO_SUGGESTIONS: Record<string, Scalar> = {}

/**
 * A provision's questions as one line to answer: the next question and the answers given on the
 * left, the review's own controls, and beside them the flow those answers take
 * (`decisionSpine.ts`). Where a map read suggests answers, the flow goes on along them in another
 * colour; they answer nothing until used.
 */
export function DecisionFlowchart({
  answers,
  notes,
  suggested,
  charts,
  chart,
  onChart,
  question,
  onAnswer,
  onClose,
}: DecisionFlowchartProps) {
  const { pack } = chart
  // Keyed by content, as the answers are: the review builds its list of flows on every render.
  const ruleKey = chart.rules.join(' ')
  const rules = useMemo(() => ruleKey.split(' '), [ruleKey])
  const [suggest, setSuggest] = useState(true)
  const [picked, setPicked] = useState<SpinePick | null>(null)
  const [quotes, setQuotes] = useState<RuleQuotesFile | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const paneRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    void loadRuleQuotes()
      .then(setQuotes)
      .catch(() => undefined)
  }, [])
  // Keyed by content: the review hands new objects on every render.
  const key = JSON.stringify([answers, Object.entries(suggested ?? {}).map(([id, s]) => [id, s.value]), notes])
  const read = useMemo(() => {
    const [given, offers, from] = JSON.parse(key) as [
      Record<string, Scalar | null>,
      [string, Scalar][],
      Record<string, string>,
    ]
    return { given, offers: Object.fromEntries(offers), from }
  }, [key])
  const full = useMemo(() => decisionSpine(pack, read.given, rules, read.offers), [pack, read, rules])
  const hasSuggestions = full.steps.some((x) => x.suggested)
  const spine = useMemo(
    () => (hasSuggestions && !suggest ? decisionSpine(pack, read.given, rules, NO_SUGGESTIONS) : full),
    [hasSuggestions, suggest, full, pack, read, rules],
  )
  const next = spine.steps.find((s) => s.ahead)?.fact ?? spine.stop?.fact ?? null
  const given = spine.steps.filter((s) => !s.ahead)
  // Finished here: the next provision still waiting, from this one on.
  const at = charts.indexOf(chart)
  const onward = next ? undefined : [...charts.slice(at + 1), ...charts.slice(0, at)].find((c) => c.waiting > 0)
  const show = (id: string) => {
    onChart(id)
    setPicked(null)
  }
  const rule = picked?.kind === 'rule' ? pack.rules.find((r) => r.id === picked.id) : undefined

  const pick = (p: SpinePick) => {
    setPicked(p)
    window.requestAnimationFrame(() => {
      const pane = paneRef.current
      const at = p.kind === 'question' ? pane?.querySelector(`[data-flow-question="${p.id}"]`) : pane
      at?.scrollIntoView({ block: 'nearest' })
      at?.querySelector<HTMLElement>('button, input, [tabindex="0"]')?.focus({ preventScroll: true })
    })
  }
  const status = [
    spine.raised.length ? `${spine.raised.length} raised for review` : '',
    spine.waiting ? `${spine.waiting} waiting on an answer` : '',
    spine.settled ? `${spine.settled} not raised` : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <DialogShell
      open
      onClose={onClose}
      title="Decision flow"
      subtitle={`${pack.title} ${pack.version}`}
      size="xl"
      expandable
      closeLabel="Close decision flow"
      contentProps={{ 'data-testid': 'decision-flow' }}
      toolbar={
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {charts.length < 2 ? (
            <p className="text-sm font-medium">{chart.label}</p>
          ) : (
            <StyledSelect
              aria-label="Provision"
              className="w-full sm:w-96"
              value={chart.id}
              options={charts.map((c) => ({ value: c.id, label: c.label, group: c.pack.title }))}
              onValueChange={show}
            />
          )}
          <p className="text-xs text-muted-foreground" data-testid="flow-status">
            {status}
          </p>
          <span className="ml-auto flex flex-wrap items-center gap-3">
            {hasSuggestions && (
              <label className="flex items-center gap-1.5 text-xs">
                <input type="checkbox" checked={suggest} onChange={(e) => setSuggest(e.target.checked)} />
                Show what the map suggests
              </label>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                svgRef.current &&
                downloadText(
                  standaloneSvg(svgRef.current),
                  `${chart.id.replace(/[^\w.-]+/g, '-')}-flow.svg`,
                  'image/svg+xml',
                )
              }
            >
              Save as image
            </Button>
          </span>
        </div>
      }
    >
      <div className="grid gap-3 lg:h-[62dvh] lg:grid-cols-[21rem_minmax(0,1fr)]">
        <aside
          ref={paneRef}
          className="min-w-0 space-y-3 rounded-md border border-border bg-card p-3 lg:overflow-y-auto"
          aria-label={rule ? 'Selected rule' : 'Questions'}
        >
          {rule ? (
            <>
              <p className="sticky -top-3 z-10 -mx-3 -mt-3 border-b border-border bg-card px-3 py-2 text-xs">
                <TextButton onClick={() => setPicked(null)}>Back to the questions</TextButton>
              </p>
              <RuleDetail pack={pack} rule={rule} quotes={quotes} />
            </>
          ) : (
            <>
              {next ? (
                <div className="space-y-1.5" data-flow-question={next.id}>
                  <p className="text-xs font-semibold text-foreground">Next question</p>
                  {question(next)}
                </div>
              ) : (
                <div className="space-y-2" data-testid="flow-finished">
                  <p className="text-xs text-muted-foreground">Nothing more is asked here.</p>
                  {onward && (
                    <div className="space-y-1 text-xs">
                      <Button size="sm" onClick={() => show(onward.id)}>
                        Go on to the next flow
                      </Button>
                      <p className="text-muted-foreground">
                        {onward.pack.title}: {onward.label}
                      </p>
                    </div>
                  )}
                </div>
              )}
              {given.length > 0 && (
                <div className="space-y-2 border-t border-border pt-2">
                  <p className="text-xs font-semibold text-foreground">
                    Answered <span className="font-normal text-muted-foreground">{given.length}</span>
                  </p>
                  {given.map((s) => (
                    <div key={s.fact.id} data-flow-question={s.fact.id}>
                      {question(s.fact)}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </aside>
        <FlowBox
          pack={pack}
          spine={spine}
          notes={read.from}
          selected={picked}
          onPick={pick}
          onAnswer={onAnswer}
          svgRef={svgRef}
          stopId={`${chart.id}:${next?.id ?? ''}`}
        />
      </div>
    </DialogShell>
  )
}
