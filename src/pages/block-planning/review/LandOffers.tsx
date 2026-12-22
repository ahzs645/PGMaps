import type { ReactNode } from 'react'
import type { Pack } from '../../../../packages/legal-rules/src/contract'
import type { Plan, ReviewCase } from '../plan'
import { groundReadCurrent, groundReadDate, groundReadOf, groundReadServes } from '../ground/record'
import { offerHints } from '@/components/legal/GroundOffers'
import {
  caseOffers,
  groundSignals,
  suggestedAnswers,
  takeOffer,
  type SuggestedAnswers,
} from '@/lib/legal/ground/caseOffers'
import type { ExceptionSignal } from '@/lib/legal/review/reviewCase'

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
  const offers = blockOffers({ plan, block, schedule, review, library })
  return offerHints(offers, (item) => offers.readOn && onChange(takeOffer(review, library, item, offers.readOn)))
}

/**
 * What the block's current ground read would answer if each offer were used, for the review's
 * flowcharts (`suggestedAnswers`); it answers nothing.
 */
export function landSuggestions(args: {
  plan: Plan
  block: string
  schedule: string
  review: ReviewCase
  library: Pack[]
}): SuggestedAnswers {
  return suggestedAnswers(args.review, args.library, blockOffers(args))
}

/** What the block's current ground read says beside an exception (`groundSignals`): evidence only. */
export function landSignals(args: {
  plan: Plan
  block: string
  schedule: string
  review: ReviewCase
}): ExceptionSignal[] {
  return groundSignals(currentBlockRead(args), args.review.date)
}

/** The block's ground read when it is current for the shape and serves the review's date. */
export function currentBlockRead({
  plan,
  block,
  schedule,
  review,
}: {
  plan: Plan
  block: string
  schedule: string
  review: ReviewCase
}) {
  const read = groundReadOf(plan, block, schedule)
  return read && groundReadCurrent(plan, read) && groundReadServes(read, review.date) ? read : undefined
}

/** The offers the block's current ground read makes, or a request for a read and why one held is not current. */
function blockOffers({
  plan,
  block,
  schedule,
  review,
  library,
}: {
  plan: Plan
  block: string
  schedule: string
  review: ReviewCase
  library: Pack[]
}) {
  const read = groundReadOf(plan, block, schedule)
  // A read speaks for the review's date only: one for that date, or today's map for a review dated today or later.
  const current = currentBlockRead({ plan, block, schedule, review })
  const stale =
    read && !groundReadCurrent(plan, read)
      ? 'The block shape changed since the ground was read. '
      : read && !current
        ? `The ground was read for ${groundReadDate(read)}; this review is dated ${review.date}. `
        : ''
  return caseOffers(review, library, current, { stale, lead: 'Read On this ground, under Land,' })
}
