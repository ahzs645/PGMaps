import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import type { CaseOffers, FactOffer } from '@/lib/legal/ground/caseOffers'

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
  return (
    <span className="block space-y-1" data-testid={testId}>
      {offer && (
        <span className="flex flex-wrap items-center gap-2">
          <span>
            Mapped ({readOn}): <strong>{offer.shown}</strong>. {offer.basis}.
          </span>
          {answered ? (
            <span className="text-muted-foreground">Answered</span>
          ) : (
            <Button size="sm" variant="outline" onClick={onUse}>
              Use
            </Button>
          )}
        </span>
      )}
      {notes.map((n) => (
        <span key={n} className="block text-muted-foreground">
          {n}
        </span>
      ))}
      <GroundSourceLinks sources={item.sources} />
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
