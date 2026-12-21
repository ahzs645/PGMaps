import { WatershedChecks } from '@/components/legal/WatershedChecks'
import { caseWatersheds } from '../reviewFile'
import { PitRecords } from './PitRecords'
import { useState, type ReactNode } from 'react'
import { Check, Pencil } from 'lucide-react'
import * as Option from 'effect/Option'
import { AsyncResult, Atom } from 'effect/reactivity'
import { useOwnedRun } from '@/lib/state/web/hooks'
import type { CommandPresentation } from '@/components/interfaces/CommandButton'
import { OfferBasis } from '@/components/legal/GroundOffers'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DisclosureCard, DisclosureRow } from '@/components/ui/disclosure'
import { StyledSelect } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { groundInstrument, groundLayer } from '@/lib/legal/groundInstruments'
import { reviewedElsewhere, type CaseOffers, type FactOffer } from '@/lib/legal/ground/caseOffers'
import { asOfLines, failedByReason, groundReadDate } from '@/lib/legal/ground/groundRecord'
import { plainQuestion } from '@/lib/legal/review/questionWording'
import { REVIEW_SCOPES, type ReviewScopeId } from '@/lib/legal/review/scopes'
import { formatValue } from '@/lib/legal/review/wording'
import { splitQuestion } from '@/lib/legal/review/worklist'
import { cn } from '@/lib/utils'
import { releaseKey, type Scalar } from '../../../../packages/legal-rules/src/contract'
import { caseFootprint, caseGroundState, type LegalCase } from '../reviewFile'
import { caseGroundReadAtom, IDLE_GROUND_READ, type CaseGroundReadState } from '../state/ground'

/**
 * Draws one of the tool's shape commands (`drawBlock`, `importShapes`) as a sidebar `CommandButton`, with the page's
 * own state and handler, so a step offers the command rather than a button of its own.
 */
export type ShapeCommands = (id: 'drawBlock' | 'importShapes', presentation?: CommandPresentation) => ReactNode

const today = () => new Date().toISOString().slice(0, 10)

/** The answer the case holds under an offer's release, if any. */
const heldValue = (legalCase: LegalCase, item: FactOffer): Scalar | undefined =>
  legalCase.review.sets[releaseKey(item.pack)]?.facts.find((f) => f.id === item.fact)?.value ?? undefined

/**
 * One mapped answer on one row: the question (two lines at most; whole in its tooltip and under *Questions to
 * answer*, where the same offer sits), what the map shows, and between that and its (i) the two things to do with it.
 * The tick uses the map's answer, recording what it rests on. The pencil answers the question here with the reviewer's
 * own choice, as answering it in the review does. Nothing is answered until one of them is pressed.
 */
function OfferRow({
  item,
  held,
  readOn,
  onUse,
  onAnswer,
}: {
  item: FactOffer
  /** The answer the case holds for this question, when it holds one. */
  held: Scalar | undefined
  readOn?: string
  onUse: () => void
  onAnswer: (value: Scalar | undefined) => void
}) {
  const [editing, setEditing] = useState(false)
  const offer = item.offer!
  const fact = item.pack.facts.find((f) => f.id === item.fact)
  const ask = plainQuestion(item.pack.id, item.fact) ?? splitQuestion(item.label).ask
  const choices =
    fact?.type === 'boolean'
      ? [
          { value: 'true', label: 'Yes' },
          { value: 'false', label: 'No' },
        ]
      : (fact?.choices ?? []).map((c) => ({ value: c, label: c }))
  return (
    <li className="flex items-center gap-2 py-1.5" data-testid={`case-offer-${item.fact}`}>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-foreground" title={ask}>
          {ask}
        </span>
        {item.differs && fact && held !== undefined && (
          <span className="block text-2xs text-warning">You answered {formatValue(fact, held)}</span>
        )}
      </span>
      <span className="flex max-w-[60%] shrink-0 items-center gap-1">
        {editing ? (
          <StyledSelect
            aria-label={`Your answer: ${ask}`}
            className="h-7 w-40 text-xs"
            value={held === undefined ? '' : String(held)}
            options={[{ value: '', label: 'Not answered' }, ...choices]}
            onValueChange={(v) => {
              setEditing(false)
              onAnswer(v === '' ? undefined : fact?.type === 'boolean' ? v === 'true' : v)
            }}
          />
        ) : (
          <strong className={cn('min-w-0 text-right', item.answered ? 'text-muted-foreground' : 'text-foreground')}>
            {offer.shown}
          </strong>
        )}
        {item.answered ? (
          <Badge tone="neutral" size="sm">
            Used
          </Badge>
        ) : (
          <Button
            size="icon-2xs"
            variant="outline"
            aria-label={item.differs ? 'Use the map’s answer instead' : 'Use this answer'}
            title={item.differs ? 'Use the map’s answer instead' : 'Use this answer'}
            onClick={onUse}
          >
            <Check className="size-3.5" aria-hidden="true" />
          </Button>
        )}
        {choices.length > 0 && (
          <Button
            size="icon-2xs"
            variant="ghost"
            aria-label={editing ? 'Keep the answer as it is' : 'Answer differently'}
            title={editing ? 'Keep the answer as it is' : 'Answer differently'}
            aria-pressed={editing}
            onClick={() => setEditing(!editing)}
          >
            <Pencil className="size-3.5" aria-hidden="true" />
          </Button>
        )}
        <OfferBasis item={item} readOn={readOn} />
      </span>
    </li>
  )
}

/** The offers under the instrument that asks them, in the order the read lists them. */
function byInstrument(offered: FactOffer[]) {
  const groups: { title: string; items: FactOffer[] }[] = []
  for (const item of offered) {
    const group = groups.find((g) => g.title === item.pack.title)
    if (group) group.items.push(item)
    else groups.push({ title: item.pack.title, items: [item] })
  }
  return groups
}

/**
 * A read in progress: a bar that moves as each layer's read ends, the count, and what is being read now. After the
 * layers, what RESULTS records nearby is read with the bar full.
 */
function ReadProgress({
  state,
  onCancel,
}: {
  state: Extract<CaseGroundReadState, { status: 'reading' }>
  onCancel?: () => void
}) {
  // Empty until the first layer is asked for, full once the last is read.
  const { done, total } = state.layers ?? { done: state.layersRead ? 1 : 0, total: 1 }
  return (
    <div className="space-y-1" role="status" data-testid="case-ground-progress">
      <div
        role="progressbar"
        aria-label="Layers read"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        className="h-1 overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none"
          style={{ width: `${total > 0 ? Math.min(100, (done / total) * 100) : 0}%` }}
        />
      </div>
      <p className="flex gap-2 text-muted-foreground">
        <span className="min-w-0 flex-1 truncate" title={state.stage}>
          {state.stage}
        </span>
        {state.layers && (
          <span className="shrink-0 tabular-nums">
            {done} of {total} layers
          </span>
        )}
        {onCancel && (
          <TextButton className="shrink-0" onClick={onCancel}>
            Cancel
          </TextButton>
        )}
      </p>
    </div>
  )
}

/**
 * The ground under a case's shape, read on the reviewer's click with the block planner's reader
 * (`readGroundInstruments`, the ground catalogue's layers from DataBC, run by `caseGroundReadAtom`),
 * kept on the case, and what it offers the review's questions. Each offer is used only by the
 * reviewer's **Use**; a read for another shape or date offers nothing and says so. The read belongs
 * to this panel: it is keyed by case, so choosing another case or leaving the step stops it.
 */
export function CaseGround({
  legalCase,
  offers,
  onReference,
  onAnswer,
  onUse,
  onOwnAnswer,
  onAddCase,
  shapeCommands,
}: {
  legalCase: LegalCase
  onAnswer: (key: string, value: string) => void
  onReference: (key: string, value: string) => void
  offers: CaseOffers
  onUse: (item: FactOffer) => void
  /** The reviewer's own answer to a question the map offers one for; `undefined` takes it back. */
  onOwnAnswer: (item: FactOffer, value: Scalar | undefined) => void
  /** Adds a case in another scope on this case's shape and date. */
  onAddCase?: (scope: ReviewScopeId) => void
  /** Draw block and Import GeoJSON, offered while the case has no shape. */
  shapeCommands?: ShapeCommands
}) {
  const [groundRun, setGroundRun] = useOwnedRun(caseGroundReadAtom)
  const state = Option.getOrElse(AsyncResult.value(groundRun), () => IDLE_GROUND_READ)
  const start = () => setGroundRun(legalCase)
  const cancel = () => setGroundRun(Atom.Reset)

  const footprint = caseFootprint(legalCase)
  if (!footprint && legalCase.shape)
    return (
      <p className="text-xs text-muted-foreground" data-testid="case-ground-none">
        The ground is read on an area; this case’s shape is a{' '}
        {legalCase.shape.type === 'LineString' || legalCase.shape.type === 'MultiLineString' ? 'line' : 'point'}.
      </p>
    )
  if (!footprint)
    return (
      <div
        className="space-y-1.5 rounded-md border border-border bg-card p-2 text-xs text-muted-foreground"
        data-testid="case-ground-none"
      >
        <p className="flex items-start gap-1">
          <span className="min-w-0 flex-1">
            No shape, so no ground to read. A drawn or imported shape becomes a new case.
          </span>
          <InfoTip label="About adding a shape">
            A block you draw, or the shapes in a GeoJSON file (in the scope chosen in Cases), become new cases with
            their own answers; this case keeps its own.
          </InfoTip>
        </p>
        {shapeCommands && (
          <div className="grid grid-cols-2 gap-1.5">
            {shapeCommands('drawBlock')}
            {shapeCommands('importShapes', { caption: 'Import GeoJSON…' })}
          </div>
        )}
      </div>
    )

  const ground = caseGroundState(legalCase)
  const read = ground.kind === 'none' ? undefined : ground.read
  const offered = offers.facts.filter((f) => f.offer)
  const toUse = offered.filter((f) => !f.answered)
  const unsettled = offers.facts.filter((f) => !f.offer && f.notes.length)
  const failed = read ? read.instruments.filter((r) => r.status === 'failed') : []
  const found = read
    ? read.instruments.flatMap((r) =>
        r.features.length ? [groundInstrument(r.instrument)?.label ?? r.instrument] : [],
      )
    : []
  const elsewhere = ground.kind === 'current' ? reviewedElsewhere(read, legalCase.scope) : []
  const date = legalCase.review.date

  if (legalCase.pitPart)
    return (
      <section className="space-y-2 rounded border p-3">
        <h4 className="font-semibold">Land, mining and access review</h4>
        <Button size="sm" onClick={start} disabled={state.status === 'reading'}>
          Check this footprint
        </Button>
        {state.status === 'reading' && <ReadProgress state={state} />}
        {state.status === 'failed' && <InlineAlert tone="error">{state.error}</InlineAlert>}
        {ground.kind === 'stale' && <InlineAlert tone="warning">{ground.why}Check this footprint again.</InlineAlert>}
        <PitRecords legalCase={legalCase} onReference={onReference} onAnswer={onAnswer} />
      </section>
    )

  // The read's control stands in the card's body, as the planner's does and as the cards beside this one keep their
  // headers to a title, a chevron and an (i): a 36 px button in a folding header read as the header's own control.
  const readButton = (label: string) => (
    <Button size="xs" onClick={start} data-testid="case-ground-read">
      {label}
    </Button>
  )

  const summary =
    state.status === 'reading'
      ? 'Reading…'
      : ground.kind === 'none'
        ? 'Not read'
        : ground.kind === 'stale'
          ? 'Out of date'
          : `Read ${read!.readOn} · ${offered.length} ${offered.length === 1 ? 'answer' : 'answers'} offered${toUse.length < offered.length ? `, ${offered.length - toUse.length} used` : ''}`

  return (
    <div data-testid="case-ground">
      <DisclosureCard
        title="From the map"
        summary={summary}
        defaultOpen={ground.kind !== 'current' || toUse.length > 0}
        help={
          <>
            Reads DataBC’s layers under the case’s shape (land, licence areas, mineral tenures, landscape units, legal
            orders) and offers the answers they bear on. A mapped answer is a candidate, never proof: nothing mapped is
            not proof of Crown land, and an answer is yours only when you use it. Each answer used records what it rests
            on.
          </>
        }
      >
        {state.status === 'reading' && <ReadProgress state={state} onCancel={cancel} />}
        {state.status === 'failed' && <InlineAlert tone="error">{state.error}</InlineAlert>}
        {ground.kind === 'none' && state.status !== 'reading' && (
          <>
            <p className="text-muted-foreground">
              {date < today()
                ? `The ground is read as it stood on ${date} where each layer’s dates allow, and as today’s map where they do not.`
                : 'The ground is read as today’s map.'}
            </p>
            {readButton('Read the ground')}
          </>
        )}
        {ground.kind === 'stale' && (
          <>
            <InlineAlert tone="warning">{ground.why}Read again to be offered answers.</InlineAlert>
            {state.status !== 'reading' && readButton('Read again')}
          </>
        )}
        {ground.kind === 'current' && (
          <>
            <div className="space-y-1.5" data-testid="case-ground-found">
              <p className="flex items-baseline gap-2 text-muted-foreground">
                <span className="min-w-0 flex-1">
                  Read on {read!.readOn}
                  {read!.asOf ? ` for ${groundReadDate(read!)}` : ''} · {read!.footprintHa.toFixed(1)} ha
                  {found.length ? ' · mapped on it:' : ' · no catalogued instrument mapped on it.'}
                </span>
                {state.status !== 'reading' && (
                  <TextButton className="shrink-0" onClick={start} data-testid="case-ground-read">
                    Read again
                  </TextButton>
                )}
              </p>
              <WatershedChecks
                rows={caseWatersheds(legalCase)}
                read={ground.read}
                date={legalCase.review.date}
                subject={legalCase.name}
              />
              {found.length > 0 && (
                <ul className="flex flex-wrap gap-1">
                  {found.map((label) => (
                    <li key={label}>
                      <Badge tone="neutral" size="sm" className="whitespace-normal text-left">
                        {label}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {elsewhere.map((e) => (
              <div
                key={e.instrument}
                className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-border px-2 py-1.5"
                data-testid="case-ground-elsewhere"
              >
                <span className="min-w-0 grow basis-52">
                  {e.label}: some of its questions are asked in a{' '}
                  {e.scopes.map((s) => REVIEW_SCOPES[s].label).join(' or ')} case, not in this{' '}
                  {REVIEW_SCOPES[legalCase.scope].label.toLowerCase()} case.{' '}
                  <InfoTip label={`Why not in this ${REVIEW_SCOPES[legalCase.scope].label.toLowerCase()} case`}>
                    A case reviews its scope’s releases ({e.packs.join(', ')} {e.packs.length === 1 ? 'is' : 'are'}{' '}
                    reviewed as {e.scopes.map((s) => REVIEW_SCOPES[s].label).join(' or ')}).{' '}
                    {e.scopes.includes('landscape')
                      ? 'Objectives set for a landscape unit are judged on the unit’s figures, not on one block’s.'
                      : 'Rules on where a block may go are judged on each block’s own ground.'}
                  </InfoTip>
                </span>
                {onAddCase &&
                  e.scopes.map((s) => (
                    <Button key={s} size="xs" variant="outline" className="ml-auto" onClick={() => onAddCase(s)}>
                      Add a {REVIEW_SCOPES[s].label.toLowerCase()} case here
                    </Button>
                  ))}
              </div>
            ))}
            {failed.length > 0 && (
              <InlineAlert tone="warning">
                <span data-testid="case-ground-failed">
                  Not read: {failed.map((r) => groundInstrument(r.instrument)?.label ?? r.instrument).join(', ')}.{' '}
                  {failed.length === 1 ? 'Its' : 'Their'} questions are offered no answer; read again to retry.{' '}
                  <InfoTip label="Why they were not read" bubbleClassName="w-80">
                    {failedByReason(failed).map(({ reason, ids }) => (
                      <span key={reason} className="block break-words">
                        <span className="font-medium">
                          {ids.map((id) => groundInstrument(id)?.label ?? id).join(', ')}:
                        </span>{' '}
                        {reason}
                      </span>
                    ))}
                  </InfoTip>
                </span>
              </InlineAlert>
            )}
            {offered.length ? (
              <div className="space-y-2" data-testid="case-ground-offers">
                <p className="flex items-baseline justify-between gap-2">
                  <span className="font-medium text-foreground">Answers the map offers</span>
                  <span className="tabular-nums text-muted-foreground">
                    {offered.length - toUse.length} of {offered.length} used
                  </span>
                </p>
                {byInstrument(offered).map((group) => (
                  <section key={group.title} aria-label={group.title}>
                    <h5 className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
                      {group.title}
                    </h5>
                    <ul className="divide-y divide-border/60">
                      {group.items.map((item) => (
                        <OfferRow
                          key={`${item.pack.id}:${item.fact}`}
                          item={item}
                          held={heldValue(legalCase, item)}
                          readOn={read!.readOn}
                          onUse={() => onUse(item)}
                          onAnswer={(value) => onOwnAnswer(item, value)}
                        />
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            ) : (
              <p className="text-muted-foreground">The read offers no answer to this case’s questions.</p>
            )}
            {unsettled.length > 0 && (
              <DisclosureRow title={`What the map does not settle (${unsettled.length})`}>
                <ul className="space-y-1.5">
                  {unsettled.map((item) => (
                    <li key={`${item.pack.id}:${item.fact}`}>
                      <span className="text-foreground">
                        {plainQuestion(item.pack.id, item.fact) ?? splitQuestion(item.label).ask}
                      </span>{' '}
                      <span className="text-muted-foreground">{item.notes.join(' ')}</span>
                    </li>
                  ))}
                </ul>
              </DisclosureRow>
            )}
            {read!.asOf && (
              <DisclosureRow title="How each layer was dated">
                <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                  {asOfLines(read!, (id) => groundLayer(id)?.title ?? id).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </DisclosureRow>
            )}
          </>
        )}
      </DisclosureCard>
    </div>
  )
}
