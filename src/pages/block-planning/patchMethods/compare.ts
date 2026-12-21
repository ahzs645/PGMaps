import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import type { Feature, MultiPolygon } from 'geojson'
import {
  disjointPatches,
  mapGeometry,
  mergeStage,
  patchCounter,
  patchFootprintIds,
  prepareFootprints,
  sizeClass,
  type Patch,
  type MergeEvent,
} from '../../forest-patches/analysis'
import { bins, type Project } from '../../forest-patches/project'
import { explainImpact, impactChanges } from './impact'
import { habitatComparison, type Habitat } from './habitat'
import { matchesSource, problem, type Rules } from './methods'

export interface Trial {
  project: Project
  kinds: Record<string, string>
  year: number
  reference: Rules
  trial: Rules
  /** Compare one schedule twice with identical rules. Omit just this proposed footprint on the left. */
  impact?: { id: string; window?: [number, number, number, number]; edge: number; habitat?: Habitat }
}

const area = (p: Patch, r: Rules) =>
  Math.round((r.size === 'young' ? p.youngHa : p.shape.getArea() / 10000) * 1e8) / 1e8
function bin(ha: number, r: Rules) {
  if (r.bands === 'order') {
    const key = sizeClass(ha)
    return key === null ? 4 : bins.indexOf(key)
  }
  const [a, b, c] = r.breaks
  return ha < a ? 0 : ha < b ? 1 : ha <= c ? 2 : 3
}
/** The two methods and the changed pieces all feed the same planner layer, in WGS84. */
export type MethodFeature = Feature<
  MultiPolygon,
  {
    id: number
    band: number
    ha: number
    whole: number
    ids: string[]
    from?: number
  }
>

/** Experimental runs have no legal facts, findings or targets. The same disjoint
 * input parts on both sides let us measure actual class changes without counting
 * connecting strips or double-counting shared ground. */
export function compareMethods(trial: Trial) {
  return prepareComparison(trial.project).calculate(trial)
}

/** Reuse the projected shapes and boundary counter for annual event dates. */
export function prepareComparison(project: Project) {
  const inputs = prepareFootprints(project)
  const counter = patchCounter(project)
  return {
    inputs,
    count: counter.count,
    calculate: (trial: Omit<Trial, 'project'>) => calculate(trial, inputs, counter),
  }
}

function calculate(
  { kinds, year, reference, trial: requested, impact }: Omit<Trial, 'project'>,
  inputs: ReturnType<typeof prepareFootprints>,
  { count, inside }: ReturnType<typeof patchCounter>,
) {
  const trial = impact ? reference : requested
  for (const r of [reference, trial]) {
    const error = problem(r)
    if (error) throw Error(error)
  }
  const selected = (r: Rules) =>
    inputs.filter((f) => {
      const age = year - f.year
      const kind = f.scenario === 'reference' ? kinds[f.id] : 'harvest'
      return age >= r.minAge && age <= r.maxAge && matchesSource(kind, r)
    })
  const left = selected(reference).filter((f) => !impact || f.scenario !== 'proposed' || f.id !== impact.id),
    right = selected(trial)
  const same = left.length === right.length && left.every((f, i) => f === right[i])
  const first = disjointPatches(left.map((f) => f.shape))
  const second = same ? first : disjointPatches(right.map((f) => f.shape))
  const changes: MethodFeature[] = []
  const previous = new Map<Geometry, number>()
  const final = new Map<Geometry, number>()
  const history: (MergeEvent & { stage: number; radius: number })[] = []
  let detail: ReturnType<typeof explainImpact> = null
  const comparable =
    (same || !!impact) &&
    reference.bands === trial.bands &&
    (trial.bands === 'order' || reference.breaks.every((n, i) => n === trial.breaks[i]))
  let changed = 0
  function apply(initial: Patch[], rules: Rules, isTrial: boolean) {
    let patches = initial
    const observer = (stage: number, radius: number) =>
      impact && isTrial ? (event: MergeEvent) => history.push({ ...event, stage, radius }) : undefined
    const trace = [{ label: 'Dissolved parts', count: patches.length }]
    if (rules.method === 'touch') {
      // Dissolve already joins shared edges. A point contact can still leave two parts.
      patches = mergeStage(patches, 0, 0, observer(1, 0))
      trace.push({ label: 'Touching', count: patches.length })
    } else {
      for (const step of rules.stages) {
        const active: Patch[] = [],
          inactive: Patch[] = []
        for (const p of patches) {
          const ha = area(p, rules)
          const yes = step.test === 'all' || (step.test === 'below' ? ha < step.ha : ha > step.ha)
          if (yes) active.push(p)
          else inactive.push(p)
        }
        patches = [
          ...inactive,
          ...mergeStage(active, step.buffer, 2 * step.buffer, observer(trace.length, step.buffer)),
        ]
        trace.push({ label: `${step.buffer * 2} m`, count: patches.length })
      }
    }
    if (impact && isTrial) detail = explainImpact(impact.id, right, initial, patches, history, count)
    const totals = [0, 0, 0, 0, 0]
    const counts = totals.map(() => 0)
    let total = 0,
      largest = 0,
      number = 0
    const features: MethodFeature[] = []
    const young = isTrial ? right : left
    for (const p of patches) {
      const ha = count(p)
      if (!(ha > 0)) continue
      const whole = area(p, rules),
        b = bin(whole, rules)
      largest = Math.max(largest, whole)
      totals[b] += ha
      counts[b]++
      total += ha
      number++
      features.push({
        type: 'Feature',
        geometry: mapGeometry(p.shape),
        properties: { id: number, band: b, ha, whole, ids: patchFootprintIds(p, young) },
      })
      if (!comparable) continue
      for (const part of p.parts) {
        if (!isTrial) {
          previous.set(part, b)
          continue
        }
        if (impact) {
          final.set(part, b)
          continue
        }
        const from = previous.get(part)
        if (from === undefined || from === b) continue
        // A changed piece is only the original young ground inside the reporting unit.
        const clipped = inside(part)
        if (!clipped || !(clipped.getArea() > 0)) continue
        const pieceHa = clipped.getArea() / 10000
        changed += pieceHa
        changes.push({
          type: 'Feature',
          geometry: mapGeometry(clipped),
          properties: {
            id: changes.length + 1,
            from,
            band: b,
            ha: pieceHa,
            whole,
            ids: patchFootprintIds({ shape: clipped, parts: [clipped], youngHa: pieceHa }, young),
          },
        })
      }
    }
    return { totals, counts, total, number, largest, trace, features }
  }
  const before = apply(first, reference, false)
  const after = apply(second, trial, true)
  if (impact && !same) {
    for (const piece of impactChanges(previous, final, inside, left)) {
      changes.push(piece)
      changed += piece.properties.ha
    }
  }
  let ground: ReturnType<typeof habitatComparison> | undefined
  let groundError: string | undefined
  if (impact?.window) {
    try {
      ground = habitatComparison(
        impact.window,
        impact.edge,
        first,
        second,
        right.find((f) => f.id === impact.id)?.shape,
        impact.habitat,
      )
    } catch (e) {
      groundError = e instanceof Error ? e.message : 'The edge measurement failed. Check the habitat polygons.'
    }
  }
  return {
    before,
    after,
    changes,
    changed: comparable ? changed : null,
    same,
    detail: detail as ReturnType<typeof explainImpact>,
    ground,
    groundError,
    added: impact ? Math.max(0, after.total - before.total) : null,
  }
}
export type Comparison = ReturnType<typeof compareMethods>
