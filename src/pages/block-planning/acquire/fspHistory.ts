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
  /** Latest approved edition in the current read, separate from any historical permit. */
  latestApproved?: FspAmendment
}

const date = (v: unknown) => {
  const t = field(v)
  const day = t?.match(/^(\d{4}-\d{2}-\d{2})(?:Z|T.*)?$/)?.[1]
  return day && new Date(day).toJSON()?.slice(0, 10) === day ? day : undefined
}

/** Each plan's amendments as mapped; a dated candidate is not a finding of legal applicability. */
export function fspHistory(
  fspId: string,
  rows: readonly Record<string, unknown>[],
  permitIssued?: string,
  today?: string,
): FspHistory {
  const byNumber = new Map<number, FspAmendment[]>()
  const rank = (status: string) => (status === 'APPROVED' ? 2 : status === 'PREVIOUS' ? 1 : 0)
  for (const p of rows) {
    if (field(p.FSP_ID) !== fspId) continue
    const number = field(p.FSP_AMENDMENT_NUMBER)
    if (!number || !/^\d{1,5}$/.test(number)) continue
    const n = Number(number)
    const status = field(p.LIFE_CYCLE_STATUS_CODE) ?? 'UNKNOWN'
    const held = byNumber.get(n)
    const previous = held?.[0]
    if (previous && rank(previous.status) > rank(status)) continue
    const amendment = {
      number: n,
      status,
      approved: date(p.AMENDMENT_APPROVAL_DATE),
      decided: date(p.PLAN_DECISION_DATE),
      starts: date(p.PLAN_START_DATE),
      ends: date(p.PLAN_END_DATE),
    }
    if (held && previous && rank(previous.status) === rank(status)) {
      if (!held.some((row) => JSON.stringify(row) === JSON.stringify(amendment))) held.push(amendment)
    } else byNumber.set(n, [amendment])
  }
  const amendments = [...byNumber.values()].map(([row]) => row).sort((a, b) => a.number - b.number)
  const numbers = amendments.map((a) => a.number)
  const skipped: number[] = []
  for (let n = numbers[0]; n < numbers[numbers.length - 1]; n++) if (!byNumber.has(n)) skipped.push(n)
  const first = numbers[0]
  const issue = date(permitIssued)
  const approval = (a: FspAmendment) => a.approved ?? (a.number === 0 ? a.decided : undefined)
  let atIssue: FspAmendment | undefined
  if (issue) {
    for (const a of [...amendments].reverse()) {
      if (rank(a.status) === 0) continue
      const rows = byNumber.get(a.number)!
      const certainlyFuture = rows.every((row) => {
        const approved = approval(row)
        if (!approved) return false
        if (approved > issue) return true
        return row.starts && row.starts > issue && row.ends && row.ends >= row.starts
      })
      if (certainlyFuture) continue

      // A newer approved or previous revision may have superseded the older one. Missing
      // dates, conflicting rows or a lapsed term are not evidence that the older one resumed.
      const approved = approval(a)
      if (
        rows.length === 1 &&
        approved &&
        approved <= issue &&
        a.starts &&
        a.starts <= issue &&
        a.ends &&
        issue <= a.ends
      ) {
        atIssue = a
      }
      break
    }
  }
  // Keep the current edition selector independent of the historical candidate. A
  // current read may have an approval date even where the full term is unavailable.
  const latestApproved = amendments
    .filter(
      (a) =>
        a.status === 'APPROVED' &&
        a.approved &&
        (!today || (a.approved <= today && (!a.starts || a.starts <= today) && (!a.ends || a.ends >= today))),
    )
    .sort((a, b) => b.approved!.localeCompare(a.approved!) || b.number - a.number)[0]
  return {
    fspId,
    ...(latestApproved ? { latestApproved } : {}),
    amendments,
    skipped,
    ...(first !== undefined && first > 0 ? { firstHeld: first } : {}),
    ...(atIssue ? { atIssue } : {}),
  }
}
