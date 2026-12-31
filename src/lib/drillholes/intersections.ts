import type { Assay, HoleData, Site } from './sites'
import { labPage, type Evidence } from './evidence'

export type ReportHole = HoleData & { site: Site }
type Component = Assay & { evidence: Evidence & { intersection: string } }

export interface Intersection {
  hole: Site
  id: string
  samples: Component[]
  /** Missing or conflicting data never turn into a synthetic interval. */
  issue?: string
  from?: number
  to?: number
  grade?: number
  recovery?: number
  printedGrade?: number
  printedRecovery?: number
  summary?: string
  allLinked: boolean
}

const same = <T>(values: T[]): T | undefined => (new Set(values).size === 1 ? values[0] : undefined)

/** Printed Au highlights are distinct from the explorer's cut-off intervals. Never bridge a missing sample. */
function combine(hole: Site, id: string, samples: Component[], repeated: Set<string>): Intersection {
  samples.sort((a, b) => a.from - b.from || a.to - b.to)
  const first = samples[0]
  const last = samples[samples.length - 1]
  const item: Intersection = {
    hole,
    id,
    samples,
    printedGrade: same(samples.map((s) => s.evidence.reportedAu)),
    printedRecovery: same(samples.map((s) => s.evidence.reportedRecovery)),
    summary: same(samples.map((s) => s.evidence.summary)),
    allLinked: samples.every(({ evidence: e }) => e.tag && e.source && labPage(e, 0) && e.check === 'matched'),
  }
  const fail = (issue: string) => ({ ...item, issue, allLinked: false })
  if (samples.some(({ evidence: e }) => e.components !== samples.length)) return fail('Check the component count')
  if (samples.some(({ evidence: e }) => !e.tag || repeated.has(e.tag))) return fail('Missing or repeated tag')
  if (samples.some((s, i) => i > 0 && Math.abs(samples[i - 1].to - s.from) > 1e-7)) return fail('Gap or overlap')
  if (samples.some((s) => (s.values[0] ?? 0) <= 0)) return fail('Incomplete or censored gold')
  if (
    samples.some(
      ({ evidence: e }) =>
        e.reportedAu !== first.evidence.reportedAu ||
        e.reportedRecovery !== first.evidence.reportedRecovery ||
        e.summary !== first.evidence.summary,
    )
  )
    return fail('Inconsistent printed values or pages')
  const average = (value: (s: Component) => number | undefined | null) => {
    let sum = 0
    const length = last.to - first.from
    for (const sample of samples) {
      const v = value(sample)
      if (v == null) return
      sum += v * ((sample.to - sample.from) / length)
    }
    return Number.isFinite(sum) ? sum : undefined
  }
  const grade = average((s) => s.values[0])
  if (grade === undefined || grade <= 0) return fail('Cannot calculate grade')
  return { ...item, from: first.from, to: last.to, grade, recovery: average((s) => s.evidence.recovery) }
}

/** The package may reuse an intersection number in a different hole. Group within a hole only. */
export function printedGold(holes: readonly ReportHole[]): Intersection[] {
  return holes.flatMap(({ site, assays }) => {
    const tags = new Set<string>()
    const repeated = new Set<string>()
    const groups = new Map<string, Component[]>()
    for (const assay of assays) {
      const e = assay.evidence
      if (e?.tag) {
        if (tags.has(e.tag)) repeated.add(e.tag)
        tags.add(e.tag)
      }
      if (!e?.intersection) continue
      const group = groups.get(e.intersection) ?? []
      group.push({ ...assay, evidence: { ...e, intersection: e.intersection } })
      groups.set(e.intersection, group)
    }
    return Array.from(groups, ([id, group]) => combine(site, id, group, repeated))
  })
}
