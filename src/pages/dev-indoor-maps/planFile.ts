/** The files the campus plan's editor writes and reads: every layer, or only the changes. Both are GeoJSON. No DOM. */
import { checkPlan, formatPlan, type CampusPlan } from './planLayers'
import { editBuilding, planChanges, tidyFeature, type PlanChanges } from './planDraft'

const FORMAT = 'campus-plan-changes'

/** The changes alone: what was added or changed, and the ids of what was removed. */
export function formatPlanChanges({ features, buildings }: PlanChanges) {
  const text = formatPlan({
    features: features.flatMap(({ now }) => now ?? []),
    buildings: Object.fromEntries(buildings.map(({ id, now }) => [id, now])),
  })
  const removed = features.flatMap(({ id, now }) => (now ? [] : [id]))
  const [start, rest] = [text.slice(0, text.indexOf('\n')), text.slice(text.indexOf('\n'))]
  return `${start}\n"format":"${FORMAT}","version":1,\n"removed":${JSON.stringify(removed)},${rest}`
}

export type IncomingPlan = CampusPlan & { removed: string[] }
/** What is in order in a file of either sort, and what is wrong with the rest. */
export function readPlanFile(value: unknown): { incoming: IncomingPlan; faults: string[] } {
  const { features, buildings, faults } = checkPlan(value)
  const { format, removed = [] } = (value ?? {}) as { format?: unknown; removed?: unknown }
  const ids = Array.isArray(removed) ? removed.filter((id): id is string => typeof id === 'string') : []
  if (format === FORMAT && (!Array.isArray(removed) || ids.length < removed.length))
    faults.push('What was removed is not a list of ids.')
  return {
    incoming: { features: features.map(tidyFeature), buildings, removed: format === FORMAT ? ids : [] },
    faults,
  }
}

/** Puts what another file has over what is here. What that file leaves out stays. */
export function takePlan(plan: CampusPlan, { features, buildings, removed }: IncomingPlan) {
  const theirs = new Map(features.map((feature) => [feature.id, feature]))
  const gone = new Set(removed)
  const here = new Set(plan.features.map(({ id }) => id))
  const next: CampusPlan = {
    features: [
      ...plan.features.flatMap((feature) => (gone.has(feature.id) ? [] : (theirs.get(feature.id) ?? feature))),
      ...features.filter(({ id }) => !here.has(id) && !gone.has(id)),
    ],
    buildings: Object.entries(buildings).reduce(
      (all, [id, facts]) => editBuilding(all, id, { use: undefined, heat: undefined, ...facts }),
      plan,
    ).buildings,
  }
  const changes = planChanges(plan, next)
  const did = (what: string) => changes.features.filter((change) => change.did === what).length
  const [added, taken] = [did('added'), did('removed')]
  return {
    plan: next,
    added,
    removed: taken,
    changed: changes.features.length - added - taken + changes.buildings.length,
  }
}
