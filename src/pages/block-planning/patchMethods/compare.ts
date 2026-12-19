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
} from '../../forest-patches/analysis'
import { bins, type Project } from '../../forest-patches/project'
import { problem, type Rules } from './methods'

export interface Trial {
  project: Project
  kinds: Record<string, string>
  year: number
  reference: Rules
  trial: Rules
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
export function compareMethods({ project, kinds, year, reference, trial }: Trial) {
  for (const r of [reference, trial]) {
    const error = problem(r)
    if (error) throw Error(error)
  }
  const inputs = prepareFootprints(project)
  const selected = (r: Rules) =>
    inputs.filter((f) => {
      const age = year - f.year
      const kind = f.scenario === 'reference' ? kinds[f.id] : 'harvest'
      return (
        age >= r.minAge &&
        age <= r.maxAge &&
        (r.inputs === 'all' || (r.inputs === 'harvest' ? kind === 'harvest' : kind !== 'fire'))
      )
    })
  const left = selected(reference),
    right = selected(trial)
  const same = left.length === right.length && left.every((f, i) => f === right[i])
  const first = disjointPatches(left.map((f) => f.shape))
  const second = same ? first : disjointPatches(right.map((f) => f.shape))
  const { count, inside } = patchCounter(project)
  const changes: MethodFeature[] = []
  const previous = new Map<Geometry, number>()
  const comparable =
    same &&
    reference.bands === trial.bands &&
    (trial.bands === 'order' || reference.breaks.every((n, i) => n === trial.breaks[i]))
  let changed = 0
  function apply(initial: Patch[], rules: Rules, isTrial: boolean) {
    let patches = initial
    const trace = [{ label: 'Dissolved parts', count: patches.length }]
    if (rules.method === 'touch') {
      // Dissolve already joins shared edges. A point contact can still leave two parts.
      patches = mergeStage(patches, 0, 0)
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
        patches = [...inactive, ...mergeStage(active, step.buffer, 2 * step.buffer)]
        trace.push({ label: `${step.buffer * 2} m`, count: patches.length })
      }
    }
    const totals = [0, 0, 0, 0, 0]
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
    return { totals, total, number, largest, trace, features }
  }
  const before = apply(first, reference, false)
  const after = apply(second, trial, true)
  return { before, after, changes, changed: comparable ? changed : null, same }
}
export type Comparison = ReturnType<typeof compareMethods>
