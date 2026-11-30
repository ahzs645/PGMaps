import { TextButton } from '@/components/ui/text-button'

export interface OfferHintProps {
  /** The answer offered, as the question's choice names it. */
  shown: string
  /** Where it came from: what was read or measured, and what to check before using it. */
  basis: string
  /** Whether the question already holds this answer. */
  answered: boolean
  onUse: () => void
  testId?: string
}

/**
 * An answer a tool offers beside a review question: what it is and where it came from, set only by
 * the reviewer's **Use**. A candidate, never a fact: nothing is answered until the click.
 */
export function OfferHint({ shown, basis, answered, onUse, testId }: OfferHintProps) {
  return (
    <span className="block space-y-0.5 text-xs" data-testid={testId}>
      <span className="block">
        Offered: <strong>{shown}</strong>{' '}
        {answered ? (
          <span className="text-muted-foreground">(in use)</span>
        ) : (
          <TextButton onClick={onUse} data-testid={testId ? `${testId}-use` : undefined}>
            Use
          </TextButton>
        )}
      </span>
      <span className="block text-muted-foreground">{basis}</span>
    </span>
  )
}
