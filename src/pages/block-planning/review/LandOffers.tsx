import type { ReactNode } from 'react'
import type { Pack } from '../../../../packages/legal-rules/src/contract'
import type { Plan, ReviewCase } from '../plan'
import { groundReadCurrent, groundReadDate, groundReadOf, groundReadServes } from '../ground/record'
import { offerHints } from '@/components/legal/GroundOffers'
import { caseOffers, takeOffer } from '@/lib/legal/ground/caseOffers'

/**
 * The land status and mineral title questions' hints, and those of the questions asking whether an
 * order covering part of the region reaches the block: what the block's current ground read offers
 * (`caseOffers`, shared with the legal review tool), each with **Use**, which answers the question,
 * and the questions it shares with other releases, and records what the answer rests on. Nothing is
 * answered without it.
 */
export function landOfferHints({
  plan,
  block,
  schedule,
  review,
  library,
  onChange,
}: {
  plan: Plan
  block: string
  schedule: string
  review: ReviewCase
  library: Pack[]
  onChange: (review: ReviewCase) => void
}): Partial<Record<string, ReactNode>> {
  const read = groundReadOf(plan, block, schedule)
  // A read speaks for the review's date only: one for that date, or today's map for a review dated today or later.
  const current = read && groundReadCurrent(plan, read) && groundReadServes(read, review.date) ? read : undefined
  const stale =
    read && !groundReadCurrent(plan, read)
      ? 'The block shape changed since the ground was read. '
      : read && !current
        ? `The ground was read for ${groundReadDate(read)}; this review is dated ${review.date}. `
        : ''
  const offers = caseOffers(review, library, current, { stale, lead: 'Read On this ground, below,' })
  return offerHints(offers, (item) => offers.readOn && onChange(takeOffer(review, library, item, offers.readOn)))
}
