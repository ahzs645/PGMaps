import { useMemo } from 'react'
import { cn } from '@/lib/utils'
import type { Spine, SpineLead, SpineOption, SpineStep } from '@/lib/legal/decisionSpine'
import { briefQuestion } from '@/lib/legal/review/questionWording'
import { formatValue } from '@/lib/legal/review/wording'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import type { Fact, Pack, Scalar } from '../../../packages/legal-rules/src/contract'

type Rule = Pack['rules'][number]
/** What the reader picked on the drawing. */
export type SpinePick = { kind: 'question'; id: string } | { kind: 'rule'; id: string }

const LINE = 15
const CHAR = 6.3
const GAP = 18
const MARGIN = 8

const shortQuestion = (pack: Pack, fact: Fact) => briefQuestion(pack.id, fact)

/** Words into lines that fit `width` pixels, at most `max` of them. */
function wrap(text: string, width: number, max: number) {
  const chars = Math.max(8, Math.floor(width / CHAR))
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    if ((line + ' ' + word).trim().length > chars && line) {
      lines.push(line)
      line = word
    } else line = (line + ' ' + word).trim()
  }
  if (line) lines.push(line)
  const kept = lines.slice(0, max)
  if (lines.length > max) kept[max - 1] = kept[max - 1].slice(0, chars - 1).trimEnd() + '…'
  return kept.map((l) => (l.length > chars + 2 ? l.slice(0, chars) + '…' : l))
}
const widthOf = (lines: string[]) => Math.max(0, ...lines.map((l) => l.length)) * CHAR

type Tone = 'taken' | 'ahead' | 'faded' | 'open'
interface Box {
  x: number
  y: number
  w: number
  h: number
  lines: string[]
}
type Item =
  | { kind: 'question'; box: Box; fact: Fact; tone: Tone; note: string }
  | { kind: 'pill'; box: Box; tone: Tone; full: string; answers?: { fact: Fact; value: Scalar } }
  | { kind: 'rule'; box: Box; rule: Rule; tone: 'raised' | 'would' }
  | { kind: 'note'; box: Box; tone: Tone }
  | { kind: 'end'; box: Box; raised: boolean; tone: Tone }
  | { kind: 'line'; d: string; tone: Tone; arrow: boolean }

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

function layout(pack: Pack, spine: Spine, W: number, noteOf: (step: SpineStep) => string) {
  const items: Item[] = []
  const cx = W / 2
  const boxW = Math.min(330, W - MARGIN * 2)
  let y = 4
  let stopY = 0
  const line = (d: string, tone: Tone, arrow = false) => items.push({ kind: 'line', d, tone, arrow })
  const down = (to: number, tone: Tone) => {
    line(`M${cx},${y} V${to}`, tone, true)
    y = to
  }
  const question = (fact: Fact, tone: Tone, note: string) => {
    const lines = wrap(shortQuestion(pack, fact), boxW - 46, 4)
    const h = lines.length * LINE + (note ? 13 : 0) + 18
    items.push({ kind: 'question', box: { x: cx - boxW / 2, y, w: boxW, h, lines }, fact, tone, note })
    y += h
  }
  const pill = (
    label: string,
    x: number,
    top: number,
    room: number,
    max: number,
    tone: Tone,
    full = label,
    answers?: { fact: Fact; value: Scalar },
  ): Box => {
    const lines = wrap(label, room - 22, max)
    const w = Math.min(room, widthOf(lines) + 24)
    const box = { x: x - w / 2, y: top, w, h: lines.length * LINE + 8, lines }
    items.push({ kind: 'pill', box, tone, full, answers })
    return box
  }
  const rules = (list: Rule[], x: number, w: number, top: number, tone: 'raised' | 'would') => {
    let at = top
    for (const rule of list) {
      const lines = wrap(rule.title, w - 20, 3)
      const h = lines.length * LINE + 27
      items.push({ kind: 'rule', box: { x: x - w / 2, y: at, w, h, lines }, rule, tone })
      at += h + 6
    }
    return at - 6
  }

  for (const step of spine.steps) {
    const tone: Tone = step.ahead ? 'ahead' : 'taken'
    question(step.fact, tone, noteOf(step))
    const fork = y + 9
    const top = y + GAP
    // The answers not taken stand beside it, faded; more than two are one line.
    const beside: SpineOption[] =
      step.others.length > 2
        ? [{ label: plural(step.others.length, 'other answer'), values: step.others.flatMap((o) => o.values) }]
        : step.others
    const takenLabel =
      step.fact.type === 'number' || step.taken.values.length < 2
        ? step.taken.label
        : formatValue(step.fact, step.value).replace(/^./, (c) => c.toUpperCase())
    const middle = beside.length ? Math.max(110, Math.min(W * 0.46, widthOf([takenLabel]) + 26)) : boxW
    const taken = pill(takenLabel, cx, top, middle, 3, tone, step.taken.label)
    const side = (W - taken.w) / 2 - MARGIN * 2
    beside.forEach((o, i) => {
      const left = beside.length > 1 && i === 0
      const x = left ? MARGIN + side / 2 : W - MARGIN - side / 2
      const full = step.others.length > 2 ? step.others.map((v) => v.label).join('; ') : o.label
      line(`M${cx},${fork} H${x} V${top}`, 'faded')
      pill(o.label, x, top, side, 2, 'faded', full)
    })
    down(top, tone)
    y = top + taken.h
    if (step.raises.length) {
      down(y + GAP, tone)
      y = rules(step.raises, cx, boxW, y, step.ahead ? 'would' : 'raised')
    }
    down(y + GAP, tone)
  }

  if (spine.stop) {
    const { fact, leads, ahead } = spine.stop
    // An answer standing for one value can be given on the drawing itself.
    const answersOf = (lead: SpineLead) =>
      !ahead && lead.values.length === 1 && (fact.type === 'boolean' || fact.type === 'choice')
        ? { fact, value: lead.values[0] }
        : undefined
    stopY = y
    question(fact, 'open', ahead ? 'Not answered, and the map suggests nothing' : 'Not answered yet')
    const outcome = (lead: SpineLead, x: number, w: number, top: number) => {
      let at = top
      if (lead.raises.length) {
        at = rules(lead.raises.slice(0, 3), x, w, at, 'would') + 6
        if (lead.raises.length > 3) at = say(`and ${plural(lead.raises.length - 3, 'more rule')}`, x, w, at) + 6
      }
      if (lead.next) at = say(`Then asks: ${shortQuestion(pack, lead.next)}`, x, w, at) + 6
      else if (!lead.raises.length) at = say('Nothing here is raised', x, w, at) + 6
      return at - 6
    }
    const say = (text: string, x: number, w: number, top: number) => {
      const lines = wrap(text, w - 16, 3)
      const h = lines.length * LINE + 12
      items.push({ kind: 'note', box: { x: x - w / 2, y: top, w, h, lines }, tone: 'open' })
      return top + h
    }
    const cols = leads.length <= Math.floor(W / 190) ? leads.length : 0
    if (cols) {
      const w = Math.min(300, (W - MARGIN * 2 - (cols - 1) * 12) / cols)
      const start = cx - (cols * w + (cols - 1) * 12) / 2 + w / 2
      const fork = y + 12
      const top = y + 26
      line(`M${cx},${y} V${fork}`, 'open')
      const xs = leads.map((_, i) => start + i * (w + 12))
      const boxes = leads.map((lead, i) => {
        line(xs[i] === cx ? `M${cx},${fork} V${top}` : `M${cx},${fork} H${xs[i]} V${top}`, 'open')
        return pill(lead.label, xs[i], top, w, 3, 'open', lead.label, answersOf(lead))
      })
      const below = top + Math.max(...boxes.map((b) => b.h)) + 20
      y = Math.max(
        ...leads.map((lead, i) => {
          line(`M${xs[i]},${boxes[i].y + boxes[i].h} V${below}`, 'open', true)
          return outcome(lead, xs[i], w, below)
        }),
      )
    } else {
      // Too many answers to stand side by side: one under another, along a rail.
      const rail = MARGIN + 6
      const from = y
      let at = y + 14
      let last = at
      const left = rail + 14
      const wide = W >= 460
      const pillRoom = wide ? (W - left) * 0.42 : W - left - MARGIN
      for (const lead of leads) {
        const lines = wrap(lead.label, pillRoom - 22, 3)
        const w = Math.min(pillRoom, widthOf(lines) + 24)
        const box = pill(lead.label, left + w / 2, at, pillRoom, 3, 'open', lead.label, answersOf(lead))
        last = box.y + box.h / 2
        line(`M${rail},${last} H${left}`, 'open')
        const ox = wide ? left + pillRoom + 18 : left + 16
        const ow = W - MARGIN - ox
        if (wide) line(`M${box.x + box.w},${last} H${ox - 1}`, 'open', true)
        const end = outcome(lead, ox + ow / 2, ow, wide ? at : box.y + box.h + 6)
        at = Math.max(end, box.y + box.h) + 12
      }
      line(`M${cx},${from} v7 H${rail} V${last}`, 'open')
      y = at - 12
    }
  } else {
    const raised = spine.raised.length + spine.wouldRaise.length
    const ahead = spine.steps.at(-1)?.ahead ?? false
    const text = raised
      ? `${raised} raised for review${spine.settled && !ahead ? `, ${spine.settled} not` : ''}`
      : 'Nothing here is raised'
    const lines = wrap(text, boxW - 30, 2)
    const w = Math.min(boxW, widthOf(lines) + 44)
    stopY = y
    items.push({
      kind: 'end',
      box: { x: cx - w / 2, y, w, h: lines.length * LINE + 14, lines },
      raised: raised > 0,
      tone: ahead ? 'ahead' : 'taken',
    })
    y += lines.length * LINE + 14
  }
  return { items, height: y + 6, stopY }
}

const STROKE: Record<Tone, string> = {
  taken: 'stroke-primary',
  ahead: 'stroke-info',
  faded: 'stroke-border',
  open: 'stroke-muted-foreground',
}

function Lines({ box, top, className }: { box: Box; top: number; className: string }) {
  return box.lines.map((l, i) => (
    <text key={i} x={box.x + box.w / 2} y={box.y + top + 11 + i * LINE} textAnchor="middle" className={className}>
      {l}
    </text>
  ))
}

/**
 * The line of questions drawn down the page at `width`, never wider: the answers taken in bold down
 * the middle, the ones not taken faded beside them, each rule raised where its answer raised it, and
 * under the question it stops at, where each answer would lead.
 */
export function DecisionSpine({
  pack,
  spine,
  width,
  notes,
  selected,
  onPick,
  onAnswer,
  svgRef,
}: {
  pack: Pack
  spine: Spine
  width: number
  /** Where an answer that is not the reviewer's own came from, by fact id. */
  notes: Readonly<Record<string, string>>
  selected: SpinePick | null
  onPick: (pick: SpinePick) => void
  /** Gives the question it stops at an answer; absent where it cannot be answered on the drawing. */
  onAnswer?: (fact: Fact, value: Scalar) => void
  svgRef: ReadonlyRef<SVGSVGElement>
}) {
  const { items, height, stopY } = useMemo(
    () =>
      layout(pack, spine, width, (s) =>
        [
          s.suggested ? 'The map suggests' : (notes[s.fact.id] ?? ''),
          // The pill says which side of the limit it falls; the figure itself stands in the box.
          s.fact.type === 'number' ? formatValue(s.fact, s.value) : '',
        ]
          .filter(Boolean)
          .join(' · '),
      ),
    [pack, spine, width, notes],
  )
  const press = (act: () => void, label: string) => ({
    role: 'button',
    tabIndex: 0,
    'aria-label': label,
    className: 'group cursor-pointer outline-none',
    onClick: act,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      e.preventDefault()
      act()
    },
  })
  const picked = (pick: SpinePick) => selected?.kind === pick.kind && selected.id === pick.id
  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role="group"
      aria-label="Decision flow"
      className="mx-auto block font-sans"
      data-stop-y={stopY}
    >
      <defs>
        {(['taken', 'ahead', 'open'] as const).map((t) => (
          <marker
            key={t}
            id={`spine-${t}`}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="9"
            markerHeight="9"
            markerUnits="userSpaceOnUse"
            orient="auto"
          >
            <path
              d="M0,0 L10,5 L0,10 z"
              className={t === 'taken' ? 'fill-primary' : t === 'ahead' ? 'fill-info' : 'fill-muted-foreground'}
            />
          </marker>
        ))}
      </defs>
      {items.map((item, i) => {
        if (item.kind === 'line')
          return (
            <path
              key={i}
              d={item.d}
              className={cn('fill-none', STROKE[item.tone])}
              strokeWidth={item.tone === 'taken' || item.tone === 'ahead' ? 2.4 : 1.2}
              strokeDasharray={item.tone === 'ahead' ? '6 4' : undefined}
              markerEnd={item.arrow && item.tone !== 'faded' ? `url(#spine-${item.tone})` : undefined}
            />
          )
        const { box } = item
        const { x, y, w, h } = box
        if (item.kind === 'question') {
          const pick: SpinePick = { kind: 'question', id: item.fact.id }
          const c = 13
          const open = item.tone === 'open'
          return (
            <g
              key={i}
              {...press(() => onPick(pick), `Question: ${shortQuestion(pack, item.fact)}`)}
              data-step={item.fact.id}
              data-tone={item.tone}
            >
              <title>{item.fact.label}</title>
              <path
                d={`M${x + c},${y} H${x + w - c} L${x + w},${y + h / 2} L${x + w - c},${y + h} H${x + c} L${x},${y + h / 2} z`}
                className={cn(
                  open ? 'fill-background' : 'fill-muted',
                  STROKE[item.tone],
                  'group-focus-visible:stroke-ring',
                )}
                strokeWidth={picked(pick) ? 3 : open ? 1.6 : 1.8}
                strokeDasharray={open || item.tone === 'ahead' ? '5 4' : undefined}
                strokeLinejoin="round"
              />
              <Lines box={box} top={9} className="fill-foreground text-[12px] font-medium" />
              {item.note && (
                <text
                  x={x + w / 2}
                  y={y + h - 9}
                  textAnchor="middle"
                  className={cn('text-[10px]', item.tone === 'ahead' ? 'fill-info' : 'fill-muted-foreground')}
                >
                  {item.note}
                </text>
              )}
            </g>
          )
        }
        if (item.kind === 'pill') {
          const gives = onAnswer && item.answers
          return (
            <g
              key={i}
              data-answer={item.tone}
              {...(gives
                ? press(() => onAnswer(gives.fact, gives.value), `Answer: ${item.full}`)
                : { className: item.tone === 'faded' ? 'opacity-80' : undefined })}
            >
              <title>{item.full}</title>
              <rect
                x={x}
                y={y}
                width={w}
                height={h}
                rx={Math.min(h / 2, 13)}
                className={cn(
                  item.tone === 'taken' ? 'fill-primary' : item.tone === 'ahead' ? 'fill-info-surface' : 'fill-card',
                  gives ? 'stroke-primary group-hover:fill-accent group-focus-visible:stroke-ring' : STROKE[item.tone],
                )}
                strokeWidth={1.2}
                strokeDasharray={item.tone === 'ahead' ? '5 3' : undefined}
              />
              <Lines
                box={box}
                top={4}
                className={cn(
                  'text-[12px]',
                  item.tone === 'faded' ? 'fill-muted-foreground' : 'font-semibold',
                  item.tone === 'taken' && 'fill-primary-foreground',
                  item.tone === 'ahead' && 'fill-info',
                  item.tone === 'open' && 'fill-foreground',
                )}
              />
            </g>
          )
        }
        if (item.kind === 'rule') {
          const pick: SpinePick = { kind: 'rule', id: item.rule.id }
          const would = item.tone === 'would'
          return (
            <g
              key={i}
              {...press(() => onPick(pick), `${would ? 'Would raise' : 'Raises'}: ${item.rule.title}`)}
              data-rule={item.rule.id}
              data-tone={item.tone}
            >
              <title>{`${item.rule.title} (${item.rule.provision})`}</title>
              <rect
                x={x}
                y={y}
                width={w}
                height={h}
                rx={6}
                className={cn(
                  would ? 'fill-card stroke-warning-border' : 'fill-warning-surface stroke-warning-border',
                  'group-focus-visible:stroke-ring',
                )}
                strokeWidth={picked(pick) ? 3 : 1.6}
                strokeDasharray={would ? '5 3' : undefined}
              />
              <text x={x + w / 2} y={y + 15} textAnchor="middle" className="fill-muted-foreground text-[10px]">
                {would ? 'Would be raised for review' : 'Raised for review'}
              </text>
              <Lines box={box} top={18} className="fill-foreground text-[12px] font-medium" />
            </g>
          )
        }
        if (item.kind === 'note')
          return (
            <g key={i}>
              <rect x={x} y={y} width={w} height={h} rx={6} className="fill-muted" />
              <Lines box={box} top={5} className="fill-muted-foreground text-[12px]" />
            </g>
          )
        return (
          <g key={i} data-testid="spine-end">
            <rect
              x={x}
              y={y}
              width={w}
              height={h}
              rx={h / 2}
              className={cn(item.raised ? 'fill-warning-surface' : 'fill-muted', STROKE[item.tone])}
              strokeWidth={2}
              strokeDasharray={item.tone === 'ahead' ? '5 3' : undefined}
            />
            <Lines box={box} top={7} className="fill-foreground text-[12px] font-semibold" />
          </g>
        )
      })}
    </svg>
  )
}
