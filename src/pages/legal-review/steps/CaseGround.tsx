import { PitRecords } from './PitRecords'
import { bcReviewDay, pitCatalogue } from '../gravelPit'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { CommandPresentation } from '@/components/interfaces/CommandButton'
import { GroundSourceLinks } from '@/components/legal/GroundOffers'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DisclosureCard, DisclosureRow } from '@/components/ui/disclosure'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { groundInstrument, groundLayer } from '@/lib/legal/groundInstruments'
import { reviewedElsewhere, type CaseOffers, type FactOffer } from '@/lib/legal/ground/caseOffers'
import type { GroundStage } from '@/lib/legal/ground/groundRead'
import {
  asOfLines,
  failedByReason,
  groundReadDate,
  groundReadFor,
  type GroundRead,
} from '@/lib/legal/ground/groundRecord'
import { plainQuestion } from '@/lib/legal/review/questionWording'
import { REVIEW_SCOPES, type ReviewScopeId } from '@/lib/legal/review/scopes'
import { splitQuestion } from '@/lib/legal/review/worklist'
import { caseFootprint, caseGroundKey, caseGroundState, CASE_SCHEDULE, type LegalCase } from '../reviewFile'

/**
 * Draws one of the tool's shape commands (`drawBlock`, `importShapes`) as a sidebar `CommandButton`, with the page's
 * own state and handler, so a step offers the command rather than a button of its own.
 */
export type ShapeCommands = (id: 'drawBlock' | 'importShapes', presentation?: CommandPresentation) => ReactNode

type State = { status: 'idle' } | { status: 'reading'; stage: string } | { status: 'failed'; error: string }

const today = () => new Date().toISOString().slice(0, 10)
const stageText = (stage: GroundStage) =>
  stage.kind === 'layer'
    ? `Reading ${stage.layer.title.toLowerCase()}… (${stage.done} of ${stage.total} layers)`
    : `Reading RESULTS precedent: ${stage.step}…`

/** One mapped answer: the question, what the map shows and what that rests on, and **Use**. */
function OfferRow({ item, onUse }: { item: FactOffer; onUse: () => void }) {
  const offer = item.offer!
  const ask = plainQuestion(item.pack.id, item.fact) ?? splitQuestion(item.label).ask
  return (
    <li
      // In a narrow pane the answer and its button wrap under the question rather than squeezing it
      // to a word a line.
      className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border/60 py-1.5 first:border-t-0 first:pt-0"
      data-testid={`case-offer-${item.fact}`}
    >
      <span className="min-w-0 grow basis-52">
        <span className="block text-foreground">{ask}</span>
        <span className="block truncate text-2xs text-muted-foreground">
          {item.differs ? 'Your answer differs from the map · ' : ''}
          {item.pack.title}
        </span>
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-2">
        <strong className="text-foreground">{offer.shown}</strong>
        <InfoTip label="What the mapped answer rests on">{offer.basis}.</InfoTip>
        {item.answered ? (
          <Badge tone="neutral" size="sm">
            Used
          </Badge>
        ) : (
          <Button size="sm" variant="outline" onClick={onUse}>
            {item.differs ? 'Use instead' : 'Use'}
          </Button>
        )}
      </span>
      <GroundSourceLinks sources={item.sources} />
    </li>
  )
}

/**
 * The ground under a case's shape, read on the reviewer's click with the block planner's reader
 * (`readGroundInstruments`, the ground catalogue's layers from DataBC), kept on the case, and what
 * it offers the review's questions. Each offer is used only by the reviewer's **Use**; a read for
 * another shape or date offers nothing and says so.
 */
export function CaseGround({
  legalCase,
  offers,
  onReference,
  onAnswer,
  onRead,
  onUse,
  onAddCase,
  shapeCommands,
}: {
  legalCase: LegalCase
  onAnswer: (key: string, value: string) => void
  onReference: (key: string, value: string) => void
  offers: CaseOffers
  onRead: (read: GroundRead) => void
  onUse: (item: FactOffer) => void
  /** Adds a case in another scope on this case's shape and date. */
  onAddCase?: (scope: ReviewScopeId) => void
  /** Draw block and Import GeoJSON, offered while the case has no shape. */
  shapeCommands?: ShapeCommands
}) {
  const [state, setState] = useState<State>({ status: 'idle' })
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [legalCase.id])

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

  async function run() {
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    const key = caseGroundKey(legalCase)
    if (!key || !footprint) return
    setState({ status: 'reading', stage: 'Starting the read…' })
    try {
      const [{ groundOverlay }, { readGroundInstruments }] = await Promise.all([
        import('@/lib/geo/albersOverlay'),
        import('@/lib/legal/ground/groundRead'),
      ])
      const readOn = legalCase.pitPart ? bcReviewDay() : today()
      const result = await readGroundInstruments({
        ...(legalCase.pitPart ? { catalogue: pitCatalogue, withPrecedent: false } : {}),
        footprint,
        block: key.block,
        schedule: CASE_SCHEDULE,
        shape: key.shape,
        signature: key.signature,
        fetch: (url, init) => fetch(url, init),
        signal: controller.signal,
        overlay: groundOverlay,
        readOn,
        asOf: groundReadFor(date, readOn),
        onProgress: (stage) => setState({ status: 'reading', stage: stageText(stage) }),
      })
      if (controller.signal.aborted) return
      onRead(result)
      setState({ status: 'idle' })
    } catch (e) {
      if (controller.signal.aborted) return setState({ status: 'idle' })
      setState({ status: 'failed', error: e instanceof Error ? e.message : 'The read failed.' })
    } finally {
      if (abort.current === controller) abort.current = null
    }
  }

  if (legalCase.pitPart)
    return (
      <section className="space-y-2 rounded border p-3">
        <h4 className="font-semibold">Land, mining and access review</h4>
        <Button size="sm" onClick={run} disabled={state.status === 'reading'}>
          Check this footprint
        </Button>
        {state.status === 'reading' && <p role="status">{state.stage}</p>}
        {state.status === 'failed' && <InlineAlert tone="error">{state.error}</InlineAlert>}
        {ground.kind === 'stale' && <InlineAlert tone="warning">{ground.why}Check this footprint again.</InlineAlert>}
        <PitRecords legalCase={legalCase} onReference={onReference} onAnswer={onAnswer} />
      </section>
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
        actions={
          state.status === 'reading' ? (
            <Button size="sm" variant="outline" onClick={() => abort.current?.abort()}>
              Cancel
            </Button>
          ) : (
            <Button
              size="sm"
              variant={ground.kind === 'current' ? 'outline' : 'default'}
              onClick={run}
              data-testid="case-ground-read"
            >
              {ground.kind === 'none' ? 'Read the ground' : 'Read again'}
            </Button>
          )
        }
      >
        {state.status === 'reading' && <p className="text-muted-foreground">{state.stage}</p>}
        {state.status === 'failed' && <InlineAlert tone="error">{state.error}</InlineAlert>}
        {ground.kind === 'none' && state.status !== 'reading' && (
          <p className="text-muted-foreground">
            {date < today()
              ? `The ground is read as it stood on ${date} where each layer’s dates allow, and as today’s map where they do not.`
              : 'The ground is read as today’s map.'}
          </p>
        )}
        {ground.kind === 'stale' && (
          <InlineAlert tone="warning">{ground.why}Read again to be offered answers.</InlineAlert>
        )}
        {ground.kind === 'current' && (
          <>
            <p className="text-muted-foreground">
              Read on {read!.readOn}
              {read!.asOf ? ` for ${groundReadDate(read!)}` : ''} · {read!.footprintHa.toFixed(1)} ha ·{' '}
              {found.length ? `on it: ${found.join(', ')}` : 'no catalogued instrument mapped on it'}.
            </p>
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
                    <Button key={s} size="sm" variant="outline" className="ml-auto" onClick={() => onAddCase(s)}>
                      Add a {REVIEW_SCOPES[s].label.toLowerCase()} case here
                    </Button>
                  ))}
              </div>
            ))}
            {failed.length > 0 && (
              <InlineAlert tone="warning">
                {failedByReason(failed)
                  .map(
                    ({ reason, ids }) =>
                      `Not read: ${ids.map((id) => groundInstrument(id)?.label ?? id).join(', ')} (${reason})`,
                  )
                  .join(' ')}{' '}
                Their questions are not offered an answer.
              </InlineAlert>
            )}
            {offered.length ? (
              <ul className="space-y-0" data-testid="case-ground-offers">
                {offered.map((item) => (
                  <OfferRow key={`${item.pack.id}:${item.fact}`} item={item} onUse={() => onUse(item)} />
                ))}
              </ul>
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
