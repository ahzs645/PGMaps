/**
 * The messages between the boundary search worker and the page (`state/search.ts`). Every ask carries
 * the id the page's connection gives it, and its reply repeats it.
 */
import type {
  BoundaryFacet,
  BoundarySearchFilters,
  BoundarySearchPage,
  BoundaryTarget,
} from '@/lib/studyArea/searchIndex'

export type BoundarySearchAsk =
  /** Reads the catalogue, and says what kinds of area are in it. */
  | { type: 'open' }
  | { type: 'page'; query: string; filters: BoundarySearchFilters; page: number; pageSize: number }
  /** Every match, for selecting them all. */
  | { type: 'targets'; query: string; filters: BoundarySearchFilters }

export type BoundarySearchReply = { id: number } & (
  | { type: 'open'; facets: BoundaryFacet[] }
  | { type: 'page'; result: BoundarySearchPage }
  | { type: 'targets'; targets: BoundaryTarget[] }
  | { type: 'error'; error: string }
)
