import { compositeHoles, compareReaches, isBorneOut } from './estimate'
import { placeHoles } from './geometry'
import { scaleOf } from './grades'
import type { DrillholePackage } from './package'
import { METALS, readHole, readSites, type Site } from './sites'

export const REACHES = [25, 50, 100] as const

/** One comparison per report. Pool counts, never report percentages. No terrain requests. */
export function validatePackage(data: DrillholePackage, progress?: (done: number, total: number) => void) {
  const reports = new Map<string, Site[]>()
  const sites = readSites(data).filter(({ view }) => view === 'holes')
  for (const site of sites) {
    const group = reports.get(site.report)
    if (group) group.push(site)
    else reports.set(site.report, [site])
  }

  const inputs = { holes: sites.length, reports: reports.size, log: 0, assays: 0, invalidDepths: 0, invalidGrades: 0 }
  const totals = METALS.map(({ column }, metal) =>
    REACHES.map((reach) => ({
      examples: scaleOf(metal).breaks.map(() => ({ id: '', compared: 0, solid: false })),
      rows: scaleOf(metal).breaks.map((cutoff) => ({
        metal: column,
        cutoff,
        reach,
        available: 0,
        compared: 0,
        testedHoles: 0,
        estimated: 0,
        both: 0,
        measured: 0,
        solidReports: 0,
      })),
    })),
  )
  let done = 0
  for (const group of reports.values()) {
    const holes = group.map((site) => ({ site, ...readHole(data, site) }))
    for (const hole of holes) {
      inputs.log += hole.log.length
      inputs.assays += hole.assays.length
      inputs.invalidDepths += hole.invalidDepths ?? 0
      inputs.invalidGrades += hole.invalidGrades ?? 0
    }
    const placed = placeHoles(holes)
    totals.forEach((ranges, metal) => {
      const holes = compositeHoles(placed, metal)
      if (!holes.length) return
      const comparisons = compareReaches(holes, REACHES, scaleOf(metal).breaks)
      ranges.forEach(({ rows, examples }, r) => {
        comparisons[r].forEach((check, i) => {
          const row = rows[i]
          for (const name of ['available', 'compared', 'testedHoles', 'estimated', 'both', 'measured'] as const)
            row[name] += check[name]
          // Prefer a report that can be drawn in solid colour. Break ties by test count.
          const solid = isBorneOut(check)
          if (solid) row.solidReports++
          const example = examples[i]
          if ((solid && !example.solid) || (solid === example.solid && check.compared > example.compared))
            examples[i] = { id: holes[0].id, compared: check.compared, solid }
        })
      })
    })
    done++
    if (done % 5 === 0 || done === reports.size) progress?.(done, reports.size)
  }

  const ratio = (hits: number, total: number) => (total ? hits / total : null)
  const results = totals.flat().flatMap(({ rows }) =>
    rows.map((row) => ({
      ...row,
      coverage: ratio(row.compared, row.available),
      precision: ratio(row.both, row.estimated),
      recall: ratio(row.both, row.measured),
    })),
  )
  return {
    made: data.made,
    inputs,
    results,
    examples: totals.map((ranges) => ranges.map(({ examples }) => examples.map(({ id }) => id))),
  }
}

export type Validation = ReturnType<typeof validatePackage>
export type ValidationRow = Validation['results'][number]
