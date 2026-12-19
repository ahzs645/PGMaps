import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js'
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import type { Polygon, MultiPolygon } from 'geojson'
import {
  disjointPatches,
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
const writer = new GeoJSONWriter()
function rings(g: Geometry) {
  const geo = writer.write(g) as Polygon | MultiPolygon
  return geo.type === 'Polygon' ? geo.coordinates : geo.coordinates.flat()
}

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
  const count = patchCounter(project)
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
    const drawn: {
      band: number
      ids: string[]
      ha: number
      whole: number
      outline: number[][][]
      original: number[][][]
    }[] = []
    // Avoid sending a district's worth of vertices to a small diagram. All areas use full precision.
    let points = 0
    for (const p of patches) {
      const ha = count(p)
      if (!(ha > 0)) continue
      const whole = area(p, rules),
        b = bin(whole, rules)
      largest = Math.max(largest, whole)
      for (const part of p.parts) {
        if (!isTrial) previous.set(part, b)
        else if (comparable && previous.get(part) !== b)
          changed += count({ shape: part, parts: [part], youngHa: part.getArea() / 10000 })
      }
      totals[b] += ha
      total += ha
      number++
      if (points <= 25000) {
        const outline = rings(p.shape),
          original = p.parts.flatMap(rings)
        points += [...outline, ...original].reduce((n, r) => n + r.length, 0)
        if (points <= 25000)
          drawn.push({ band: b, ha, whole, outline, original, ids: patchFootprintIds(p, isTrial ? right : left) })
      }
    }
    return { totals, total, number, largest, trace, drawn: drawn.length === number ? drawn : null }
  }
  const before = apply(first, reference, false)
  const after = apply(second, trial, true)
  return { before, after, changed: comparable ? changed : null, same }
}
export type Comparison = ReturnType<typeof compareMethods>
