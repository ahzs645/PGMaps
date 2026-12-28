/**
 * Step 5's sub view, for the session: *Summary* until the reviewer opens another or a link names a
 * section. Portable.
 */
import { Atom } from 'effect/reactivity'
import type { ReviewSection } from '../steps/types'

export const REVIEW_VIEWS = [
  { value: 'summary', label: 'Summary' },
  { value: 'questions', label: 'Questions' },
  { value: 'land', label: 'Land' },
  { value: 'streams', label: 'Streams' },
  { value: 'records', label: 'Records' },
] as const
export type ReviewViewId = (typeof REVIEW_VIEWS)[number]['value']

/** The view each section a link can name is in. */
export const VIEW_OF: Record<ReviewSection, ReviewViewId> = {
  landscape: 'land',
  block: 'questions',
  crossings: 'streams',
  fsp: 'records',
  records: 'records',
  ground: 'land',
}

export const reviewViewAtom = Atom.make<ReviewViewId>('summary').pipe(
  Atom.keepAlive,
  Atom.withLabel('block-planning:review-view'),
)
