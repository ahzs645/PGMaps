import { useMemo, useState } from 'react'
import {
  applyCrownReviews,
  proposalId,
  reviewedCrown,
  type CrownDecision,
  type CrownDecisions,
  type ReviewSite,
} from '@/lib/forestry/crownReview'
import type { Crown } from '@/lib/forestry/forestScene'

const storageKey = (id: string) => 'pgmaps-crown-review-v1-' + id
function read(id: string, scan: ReviewSite) {
  const decisions: CrownDecisions = {}
  try {
    const data = JSON.parse(localStorage.getItem(storageKey(id)) ?? '{}')
    for (const p of scan.proposals) {
      const k = proposalId(p),
        value = data[k]
      if (value?.status === 'rejected' || (value?.status === 'accepted' && reviewedCrown(value.outline, scan.ground)))
        decisions[k] = value
    }
    return { decisions, temporary: false }
  } catch {
    return { decisions, temporary: true }
  }
}

/** Use a distinct key per survey revision. A hidden or unloaded survey never receives another survey's edits. */
export function useCrownReview(id: string, scan: ReviewSite | undefined, baseline: Crown[] | undefined) {
  const [changes, save] = useState<Record<string, ReturnType<typeof read>>>({})
  const stored = useMemo(() => (scan ? read(id, scan) : undefined), [scan, id])
  const { decisions, temporary } = changes[id] ?? stored ?? { decisions: {}, temporary: false }
  const review = useMemo(
    () =>
      scan && baseline && Object.values(decisions).some((d) => d.status === 'accepted')
        ? applyCrownReviews(scan, baseline, decisions)
        : undefined,
    [scan, baseline, decisions],
  )
  function decide(key: string, value: CrownDecision | undefined) {
    const next = { ...decisions }
    if (value) next[key] = value
    else delete next[key]
    let temporary = false
    try {
      localStorage.setItem(storageKey(id), JSON.stringify(next))
    } catch {
      temporary = true
    }
    save((current) => ({ ...current, [id]: { decisions: next, temporary } }))
  }
  return { id, review, decisions, decide, temporary }
}
