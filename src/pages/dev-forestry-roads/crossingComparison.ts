import { resolveConstraint } from './constraints'
import { buildCrossingRegister } from './crossingRegister'
import { DOUBLE_LINE_EDGE_TYPES, LIKELY_BRIDGE_ORDER } from './crossingStructure'
import type { StructureRead } from './state/crossingContext'
import type { Alignment, ContextFeature, Coordinate, Crossing, RoadAnalysis } from './types'

/** Reuse a lookup at the same physical site on another alignment, never by station alone. */
export function structureReadKey(feature: ContextFeature, point: Coordinate) {
  const source = feature.streamSource
  return JSON.stringify([
    feature.id,
    ...point.map((v) => v.toFixed(7)),
    source?.retrievedAt,
    source?.edgeType,
    source?.streamOrder,
  ])
}

interface Estimate {
  label: string
  /** First site in this group that still needs a lookup. */
  check?: Crossing
}

function screening(feature: ContextFeature, crossing: Crossing, reads: ReadonlyMap<string, StructureRead>): Estimate {
  const read = reads.get(structureReadKey(feature, crossing.coordinate))
  if (read) return { label: read.incomplete ? `${read.kind} (partial)` : read.kind }
  const source = feature.streamSource
  if (!source || (source.streamOrder == null && source.edgeType == null)) return { label: 'unknown' }
  // Order alone can flag a large stream. Low order cannot rule out a recorded bridge.
  if ((source.streamOrder ?? 0) >= LIKELY_BRIDGE_ORDER) return { label: 'bridge' }
  // A pond could overturn the edge rule, so check its area before suggesting a bridge.
  const waterbody = source.edgeType != null && DOUBLE_LINE_EDGE_TYPES.includes(source.edgeType)
  return { label: waterbody ? 'Check waterbody' : 'Check structure', check: crossing }
}

/** Count mapped sites once and outstanding environmental reviews once per reach. */
export function compareCrossings(
  alignment: Alignment,
  analysis: RoadAnalysis,
  context: ContextFeature[],
  reads: ReadonlyMap<string, StructureRead>,
) {
  const streams = new Map(context.filter((f) => f.kind === 'stream').map((f) => [f.id, f]))
  const register = buildCrossingRegister({ alignment, analysis, context })
  const reviews = new Set<string>()
  const structures = new Map<string, Estimate & { count: number }>()
  const crossings = analysis.crossings.filter((c) => c.kind === 'stream')
  for (const row of register.rows) {
    const mapped = row.mapped
    if (!mapped) continue
    const feature = streams.get(mapped.featureId)
    if (row.classStatus !== 'reviewed' || !feature || resolveConstraint(feature).blocked) reviews.add(mapped.featureId)
    const site = crossings.find((c) => c.featureId === mapped.featureId && c.chainage === mapped.chainage)
    const estimate =
      row.structure.kind === 'culvert'
        ? { label: 'placed culvert' }
        : row.structure.kind === 'record'
          ? { label: row.structure.label.replace(' (crossing record)', ' (recorded)') }
          : feature && site
            ? screening(feature, site, reads)
            : { label: 'unknown' }
    const group = structures.get(estimate.label)
    if (group) group.count++
    else structures.set(estimate.label, { ...estimate, count: 1 })
  }
  return {
    count: register.mappedCount,
    pending: reviews.size,
    first: crossings.find((c) => reviews.has(c.featureId)) ?? crossings[0],
    estimates: [...structures.values()],
  }
}
