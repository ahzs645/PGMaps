import type { Table } from './package'

/** Optional text and links supplied by the person opening the package. The check refers to gold only. */
const CHECKS = ['matched', 'different', 'provisional', 'missing', 'limit'] as const
export type GoldCheck = (typeof CHECKS)[number]

export interface Evidence {
  tag?: string
  source?: string
  certificate?: string
  /** Where a laboratory separates analytes across PDF pages. In metal order. */
  panels?: (string | undefined)[]
  check?: GoldCheck
  /** Percent. Values above 100 can be genuine transcriptions. */
  recovery?: number
  /** Positive ppm reporting limits in metal order, only on censored results. */
  limits?: (number | undefined)[]
  /** A printed gold intersection and the expected number of samples, repeated on every component. */
  intersection?: string
  components?: number
  reportedAu?: number
  reportedRecovery?: number
  summary?: string
}

/** Allow only a physical PDF page in this ARIS report. Never turn arbitrary package text into a link. */
export function reportPage(report: string, input?: string): string | undefined {
  const page = input
    ?.trim()
    .match(
      /^https:\/\/apps\.nrs\.gov\.bc\.ca\/pub\/aris\/Report\/(\d{1,7})([a-z]\d{0,2})?\.pdf\/?#page=([1-9]\d{0,5})$/i,
    )
  if (!page || !/^\d{1,7}$/.test(report) || Number(page[1]) !== Number(report)) return
  return `https://apps.nrs.gov.bc.ca/pub/aris/Report/${page[1]}${page[2] ?? ''}.pdf/#page=${page[3]}`
}

export function labPage(evidence: Evidence | undefined, metal: number) {
  return evidence?.panels?.[metal] ?? evidence?.certificate
}

/** No extra objects per assay in packages without evidence columns. */
export function assayEvidence(
  report: string,
  row: string[],
  at: Table['at'],
  values: (number | null)[],
  columns: readonly { column: string }[],
) {
  const text = (name: string) => row[at[name]]?.trim() || undefined
  const amount = (name: string) => {
    const value = text(name)
    if (!value || !/^(?:\d+\.?\d*|\.\d+)$/.test(value)) return
    const n = Number(value)
    return Number.isFinite(n) ? n : undefined
  }
  const tag = text('tag')
  const source = reportPage(report, text('source'))
  const panels = columns.map(({ column }) => reportPage(report, text('certificate' + column)))
  const certificate = reportPage(report, text('certificate'))
  const check = CHECKS.find((c) => c === text('check'))
  const recovery = amount('recovery')
  const limits = columns.map(({ column }, index) =>
    values[index] === 0 ? amount('limit' + column) || undefined : undefined,
  )
  const intersection = text('intersection')
  if (
    !tag &&
    !source &&
    !certificate &&
    !panels.some(Boolean) &&
    !check &&
    recovery === undefined &&
    !limits.some(Boolean) &&
    !intersection
  )
    return {}
  const evidence: Evidence = {
    tag,
    source,
    certificate,
    panels: panels.some(Boolean) ? panels : undefined,
    check,
    recovery,
    limits,
  }
  if (intersection) {
    const count = amount('components')
    evidence.intersection = intersection
    evidence.components = count && Number.isSafeInteger(count) ? count : undefined
    evidence.reportedAu = amount('reportedAu') || undefined
    evidence.reportedRecovery = amount('reportedRecovery')
    evidence.summary = reportPage(report, text('summary'))
  }
  return { evidence }
}
