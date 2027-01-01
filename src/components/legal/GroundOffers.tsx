import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import type { CaseOffers, FactOffer } from '@/lib/legal/ground/caseOffers'

/** The DataBC layers an answer was read from, each linked to its catalogue record. */
export function GroundSourceLinks({ sources }: Pick<FactOffer, 'sources'>) {
  if (!sources.length) return null
  return (
    <span className="block text-xs text-muted-foreground">
      BC Data Catalogue ·{' '}
      {sources.map((source, index) => (
        <span key={source.catalogue}>
          {index > 0 && ' · '}
          <a href={source.catalogue} target="_blank" rel="noreferrer" className="underline">
            {source.title}
          </a>
        </span>
      ))}
    </span>
  )
}

/**
 * What a mapped answer rests on, behind an (i) beside it: what the read found, the day it was read and the layers it
 * came from. A click pins the bubble, so its links can be followed. It keeps the answer's row to one line; the
 * sentence and the layer list under every answer made a read of thirteen answers two screens long.
 */
export function OfferBasis({ item, readOn }: { item: FactOffer; readOn?: string }) {
  if (!item.offer && !item.sources.length) return null
  return (
    <InfoTip label="What the mapped answer rests on" bubbleClassName="w-80">
      {item.offer && (
        <span className="block">
          {item.offer.basis}.{readOn ? ` Read on ${readOn}.` : ''}
        </span>
      )}
      {item.sources.length > 0 && (
        <span className={item.offer ? 'mt-1 block' : 'block'}>
          <GroundSourceLinks sources={item.sources} />
        </span>
      )}
    </InfoTip>
  )
}

/** A mapped candidate with **Use**, which answers the question and records what the answer rests on. */
export function OfferLine({
  testId,
  readOn,
  item,
  onUse,
}: {
  testId: string
  readOn?: string
  item: FactOffer
  onUse: () => void
}) {
  const { offer, notes, answered } = item
  // Before a read, every land and order question carried the same three lines asking for one. They are behind an (i).
  if (!offer && !readOn && notes.length)
    return (
      <span className="inline-flex" data-testid={testId}>
        <InfoTip showLabel label="Map not read" bubbleClassName="w-80">
          {notes.map((n) => (
            <span key={n} className="block">
              {n}
            </span>
          ))}
          {item.sources.length > 0 && (
            <span className="mt-1 block">
              <GroundSourceLinks sources={item.sources} />
            </span>
          )}
        </InfoTip>
      </span>
    )
  return (
    <span className="block space-y-0.5" data-testid={testId}>
      {offer && (
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span>
            Mapped: <strong>{offer.shown}</strong>
          </span>
          <OfferBasis item={item} readOn={readOn} />
          {answered ? (
            <span className="text-muted-foreground">Answered</span>
          ) : (
            <Button size="2xs" variant="outline" onClick={onUse}>
              Use
            </Button>
          )}
        </span>
      )}
      {notes.map((n, i) => (
        <span key={n} className="flex items-start gap-1 text-muted-foreground">
          <span className="min-w-0">{n}</span>
          {/* With nothing offered, the layers the answer would come from sit behind the note's (i). */}
          {!offer && i === notes.length - 1 && <OfferBasis item={item} />}
        </span>
      ))}
      {!offer && !notes.length && <OfferBasis item={item} />}
    </span>
  )
}

/**
 * The offers as hints under each question, by fact id: the mapped candidate with **Use**, the notes
 * the read could not settle, and a line for each question no public layer answers. Nothing is
 * answered without the reviewer's click.
 */
export function offerHints(offers: CaseOffers, onUse: (item: FactOffer) => void): Partial<Record<string, ReactNode>> {
  const hints: Partial<Record<string, ReactNode>> = { ...offers.notMapped }
  for (const item of offers.facts)
    hints[item.fact] = (
      <OfferLine
        testId={`${item.kind}-offer-${item.fact}`}
        readOn={offers.readOn}
        item={item}
        onUse={() => onUse(item)}
      />
    )
  return hints
}
