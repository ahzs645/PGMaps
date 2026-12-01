import { useEffect, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DisclosureCard, DisclosureRow } from '@/components/ui/disclosure'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { groundInstrument, groundLayer } from '@/lib/legal/groundInstruments'
import type { CaseOffers, FactOffer } from '@/lib/legal/ground/caseOffers'
import type { GroundStage } from '@/lib/legal/ground/groundRead'
import {
  asOfLines,
  failedByReason,
  groundReadDate,
  groundReadFor,
  type GroundRead,
} from '@/lib/legal/ground/groundRecord'
import { plainQuestion } from '@/lib/legal/review/questionWording'
import { splitQuestion } from '@/lib/legal/review/worklist'
import { caseFootprint, caseGroundKey, caseGroundState, CASE_SCHEDULE, type LegalCase } from '../reviewFile'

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
      className="flex items-center gap-2 border-t border-border/60 py-1.5 first:border-t-0 first:pt-0"
      data-testid={`case-offer-${item.fact}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-foreground">{ask}</span>
        <span className="block truncate text-2xs text-muted-foreground">
          {item.differs ? 'Your answer differs from the map · ' : ''}
          {item.pack.title}
        </span>
      </span>
      <strong className="shrink-0 text-foreground">{offer.shown}</strong>
      <InfoTip label="What the mapped answer rests on">{offer.basis}.</InfoTip>
      {item.answered ? (
        <Badge tone="neutral" size="sm" className="shrink-0">
          Used
        </Badge>
      ) : (
        <Button size="sm" variant="outline" className="shrink-0" onClick={onUse}>
          {item.differs ? 'Use instead' : 'Use'}
        </Button>
      )}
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
  onRead,
  onUse,
}: {
  legalCase: LegalCase
  offers: CaseOffers
  onRead: (read: GroundRead) => void
  onUse: (item: FactOffer) => void
}) {
  const [state, setState] = useState<State>({ status: 'idle' })
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [legalCase.id])

  const footprint = caseFootprint(legalCase)
  if (!footprint)
    return (
      <p className="text-xs text-muted-foreground" data-testid="case-ground-none">
        {legalCase.shape
          ? `The ground is read on an area; this case’s shape is a ${legalCase.shape.type === 'LineString' || legalCase.shape.type === 'MultiLineString' ? 'line' : 'point'}.`
          : 'Add a shape to this case (Cases → Import shapes, or draw a block) to read the ground under it and be offered answers.'}
      </p>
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
      const result = await readGroundInstruments({
        footprint,
        block: key.block,
        schedule: CASE_SCHEDULE,
        shape: key.shape,
        signature: key.signature,
        fetch: (url, init) => fetch(url, init),
        signal: controller.signal,
        overlay: groundOverlay,
        readOn: today(),
        asOf: groundReadFor(date, today()),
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
