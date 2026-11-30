import patch from '../spatial/patch-analysis.json'
import riparian from '../spatial/riparian-analysis.json'
import viaPerspective from '../spatial/via-perspective.json'
import roadRiparian from '../spatial/road-riparian-screen.json'
import roadCrossDrains from '../spatial/road-cross-drains.json'
import type { Pack, FactSet, Scalar } from '../src/contract'

/** Every described calculation a release may bind a fact to (`spatialBindings`). Add a new one here. */
export const operations = [patch, riparian, viaPerspective, roadRiparian, roadCrossDrains]
export type Measurement = { operation: string; output: string; value: Scalar | null; evidence: string }

/** A release binds an engine output by name and unit. Missing measurements stay unknown. */
export function spatialFacts(pack: Pack, measurements: Measurement[]): FactSet['facts'] {
  return (pack.spatialBindings ?? []).map((binding) => {
    const measurement = measurements.find((m) => m.operation === binding.operation && m.output === binding.output)
    return {
      id: binding.fact,
      value: measurement?.value ?? null,
      evidence: measurement?.evidence ?? 'No measurement for this plan and interval.',
    }
  })
}
