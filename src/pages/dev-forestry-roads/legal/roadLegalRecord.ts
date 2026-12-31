/**
 * The road's legal review as the project keeps it (`Alignment.legal`), and its tolerant reader. Kept apart from
 * `roadLegal.ts` so reading a project does not load the rule library. Free of DOM and network access.
 */
import { parseReviewCase, type ReviewCase } from '@/lib/legal/review/reviewCase'

/** The road's legal review: its own case and one per mapped crossing, by register row id. */
export interface RoadLegalRecord {
  road?: ReviewCase
  crossings?: Record<string, ReviewCase>
}

/** A kept record read back tolerantly: a case that does not read is left out; nothing left reads as absent. */
export function parseRoadLegal(raw: unknown): RoadLegalRecord | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const value = raw as Record<string, unknown>
  const road = parseReviewCase(value.road)
  const crossings: Record<string, ReviewCase> = {}
  if (value.crossings && typeof value.crossings === 'object' && !Array.isArray(value.crossings))
    for (const [key, entry] of Object.entries(value.crossings as Record<string, unknown>).slice(0, 2000)) {
      const read = parseReviewCase(entry)
      if (read && key.startsWith('mapped:')) crossings[key] = read
    }
  const out: RoadLegalRecord = {
    ...(road ? { road } : {}),
    ...(Object.keys(crossings).length ? { crossings } : {}),
  }
  return Object.keys(out).length ? out : undefined
}
