import { disjointPatches } from '../../forest-patches/analysis'
import { periodYears } from '../plan'
import { prepareComparison, type Trial } from './compare'
import { matchesSource } from './methods'

export type EvolutionInput = Pick<Trial, 'project' | 'kinds' | 'reference'> & { id: string }

type Sources = ReturnType<typeof prepareComparison>

/** Assign each hectare once. Earlier categories (recorded harvest and fire)
 * take priority over other records, then proposals. Partial overlap between fire
 * and harvest is identified by inclusion–exclusion on the two dissolved sets. */
function sources({ inputs, count }: Sources, year: number, { kinds, reference: r }: EvolutionInput, total: number) {
  const young = inputs.filter(
    (f) =>
      f.scenario === 'reference' &&
      matchesSource(kinds[f.id], r) &&
      year - f.year >= r.minAge &&
      year - f.year <= r.maxAge,
  )
  const area = (parts: typeof inputs) => disjointPatches(parts.map((f) => f.shape)).reduce((n, p) => n + count(p), 0)
  const fire = young.filter((f) => kinds[f.id] === 'fire')
  const harvest = young.filter((f) => kinds[f.id] === 'harvest')
  const burnt = area(fire)
  const cut = area(harvest)
  const both = [...harvest, ...fire]
  const union = fire.length && harvest.length ? area(both) : cut + burnt
  const baseline = both.length === young.length ? union : area(young)
  return {
    harvest: Math.max(0, union - burnt),
    fire: Math.max(0, union - cut),
    overlap: Math.max(0, cut + burnt - union),
    other: Math.max(0, baseline - union),
    planned: Math.max(0, total - baseline),
  }
}

/** All eligibility changes are discrete. Between consecutive events the active
 * set, geometry and rules are identical, so reuse the last answer throughout. */
export function patchEvolution(input: EvolutionInput) {
  const { id, project, reference, kinds } = input
  const { startYear } = project
  const endYear = periodYears(startYear).at(-1)!
  const prepared = prepareComparison(project)
  const windows = prepared.inputs
    .filter((f) => f.scenario === 'proposed' || matchesSource(kinds[f.id], reference))
    .map((f) => ({ id: f.id, from: f.year + reference.minAge, until: f.year + reference.maxAge + 1 }))
  function snapshot(year: number) {
    const { after, detail, changed, added } = prepared.calculate({
      kinds,
      year,
      reference,
      trial: reference,
      impact: { id, edge: 0 },
    })
    const neighbours = [...new Set(detail?.members.flatMap((p) => p.ids))].filter((other) => other !== id)
    return {
      young: after.total,
      patches: after.number,
      added,
      changed,
      linked: detail ? detail.members.reduce((n, m) => n + m.countedHa, 0) : null,
      neighbours,
      ...sources(prepared, year, input, after.total),
    }
  }
  let state = snapshot(startYear)
  return Array.from({ length: endYear - startYear + 1 }, (_, i) => {
    const year = i + startYear
    const entering = windows.filter((w) => w.from === year).map((w) => w.id)
    const leaving = windows.filter((w) => w.until === year).map((w) => w.id)
    const prev = state
    if (i && (entering.length || leaving.length)) state = snapshot(year)
    const joined = state.neighbours.filter((other) => !prev.neighbours.includes(other))
    const lost = prev.neighbours.filter((other) => !state.neighbours.includes(other))
    return { year, ...state, entering, leaving, joined, lost }
  })
}
export type Evolution = ReturnType<typeof patchEvolution>
