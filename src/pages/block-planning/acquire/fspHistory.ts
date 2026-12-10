const field = (value: unknown) =>
  typeof value === 'string' && value.trim()
    ? value.trim()
    : typeof value === 'number' && Number.isFinite(value)
      ? String(value)
      : undefined

export interface FspAmendment {
  number: number
  status: string
  approved?: string
  decided?: string
  starts?: string
  ends?: string
}

export interface FspHistory {
  fspId: string
  amendments: FspAmendment[]
  /** Numbers between the first and last held that the layer skips. */
  skipped: number[]
  /** The first amendment the layer holds, when it is not the original plan. */
  firstHeld?: number
  /** A mapped candidate whose approval and term cover the stated permit issue date. */
  atIssue?: FspAmendment
}

const date = (v: unknown) => {
  const t = field(v)
  const day = t?.match(/^(\d{4}-\d{2}-\d{2})(?:Z|T.*)?$/)?.[1]
  return day && new Date(day).toJSON()?.slice(0, 10) === day ? day : undefined
}

/** Each plan's amendments as mapped; a dated candidate is not a finding of legal applicability. */
export function fspHistory(fspId: string, rows: readonly Record<string, unknown>[], permitIssued?: string): FspHistory {
  const byNumber = new Map<number, FspAmendment>()
  const conflicting = new Set<number>()
  const rank = (status: string) => (status === 'APPROVED' ? 2 : status === 'PREVIOUS' ? 1 : 0)
  for (const p of rows) {
    if (field(p.FSP_ID) !== fspId) continue
    const number = field(p.FSP_AMENDMENT_NUMBER)
    if (!number || !/^\d{1,4}$/.test(number)) continue
    const n = Number(number)
    const status = field(p.LIFE_CYCLE_STATUS_CODE) ?? 'UNKNOWN'
    const previous = byNumber.get(n)
    if (previous && rank(previous.status) > rank(status)) continue
    const amendment = {
      number: n,
      status,
      approved: date(p.AMENDMENT_APPROVAL_DATE),
      decided: date(p.PLAN_DECISION_DATE),
      starts: date(p.PLAN_START_DATE),
      ends: date(p.PLAN_END_DATE),
    }
    if (previous && rank(previous.status) === rank(status)) {
      if (JSON.stringify(previous) !== JSON.stringify(amendment)) conflicting.add(n)
      continue
    }
    conflicting.delete(n)
    byNumber.set(n, amendment)
  }
  const amendments = [...byNumber.values()].sort((a, b) => a.number - b.number)
  const numbers = amendments.map((a) => a.number)
  const skipped: number[] = []
  for (let n = numbers[0]; n < numbers[numbers.length - 1]; n++) if (!numbers.includes(n)) skipped.push(n)
  const first = numbers[0]
  const issue = date(permitIssued)
  const eligible = issue
    ? amendments.filter((a) => {
        // An amendment's approval takes precedence over the base plan's decision date.
        const approved = a.approved ?? (a.number === 0 ? a.decided : undefined)
        return (
          rank(a.status) > 0 &&
          approved &&
          approved <= issue &&
          a.starts &&
          a.starts <= issue &&
          a.ends &&
          issue <= a.ends
        )
      })
    : []
  const latest = eligible.at(-1)
  // Conflicting rows for this or a later mapped approved amendment cannot prove an older one applied.
  const atIssue =
    latest && !amendments.some((a) => a.number >= latest.number && conflicting.has(a.number)) ? latest : undefined
  return {
    fspId,
    amendments,
    skipped,
    ...(first !== undefined && first > 0 ? { firstHeld: first } : {}),
    ...(atIssue ? { atIssue } : {}),
  }
}
