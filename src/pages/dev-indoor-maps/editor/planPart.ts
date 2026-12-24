import { Building2, Shapes } from 'lucide-react'
import { buildingNames } from '../campusPage'
import { planTitle, removeFeature, reshape, type PlanProblem } from '../planDraft'
import { buildingHeats, buildingUses, planKinds, type CampusPlan } from '../planLayers'
import {
  canRemoveCorner,
  cornerAt,
  metresToDegrees,
  middleOf,
  moveCorner,
  moveShape,
  removeCorner,
  roundabout,
  type Corner,
} from '../planOutline'
import type { XY } from '../walking'
import { textMatches, type Check, type SearchItem, type Selection } from './registry'
import type { EditorStep } from './steps'

// The layers of the campus plan for the search, Check the map and the keys. No DOM.

export type PlanContext = {
  plan: CampusPlan
  problems: readonly PlanProblem[]
  /** What is open in the panel. */
  chosen: { id?: string; building?: string; corner?: Corner }
  act: (act: { edit: (plan: CampusPlan) => CampusPlan; field?: string }) => void
  /** Opens something in the panel, or nothing. `show` brings places into view. */
  choose: (next?: { id?: string; building?: string; corner?: Corner }, show?: readonly XY[]) => void
  goTo: (step: EditorStep, options?: { reveal: boolean }) => void
}

const LIMIT = 12

/** Moves a corner, or all of it, by metres. The file has tenths of a metre, so a shorter way is one of those. */
export function nudgePlan(plan: CampusPlan, id: string, corner: Corner | undefined, [east, north]: XY): CampusPlan {
  return reshape(plan, id, (shape) => {
    const at = (corner && cornerAt(shape, corner)) ?? middleOf({ shape })
    const by = metresToDegrees(at, [east, north])
    return corner ? moveCorner(shape, corner, [at[0] + by[0], at[1] + by[1]]) : moveShape(shape, by)
  })
}

export function searchPlan({ plan, goTo, choose }: PlanContext, query: string): SearchItem[] {
  const features = plan.features
    .filter(({ name, kind, ref, text }) => textMatches([name, planKinds[kind].label, ref, text].join(' '), query))
    .slice(0, LIMIT)
    .map(
      (feature): SearchItem => ({
        id: feature.id,
        kind: 'Campus plan',
        name: planTitle(feature),
        detail: [feature.name && planKinds[feature.kind].label, feature.status === 'proposed' && 'Proposed']
          .filter(Boolean)
          .join(' · '),
        icon: Shapes,
        open: () => {
          goTo('plan')
          choose({ id: feature.id }, roundabout(feature))
        },
      }),
    )
  const buildings = Object.entries(plan.buildings)
    .filter(([id]) => textMatches(['building', id, buildingNames[id]].join(' '), query))
    .map(
      ([id, { use, heat }]): SearchItem => ({
        id,
        kind: 'Building uses',
        name: buildingNames[id] ?? 'Building ' + id,
        detail: [use && buildingUses[use], heat && buildingHeats[heat]].filter(Boolean).join(' · '),
        icon: Building2,
        open: () => {
          goTo('plan')
          choose({ building: id })
        },
      }),
    )
  return [...features, ...buildings]
}

export const planChecks = ({ plan, problems, goTo, choose }: PlanContext): Check[] => [
  {
    id: 'plan-look',
    title: 'Changes to the campus plan worth a look',
    explain: 'These can be saved, but their outline looks wrong or no map shows them.',
    run: () =>
      problems.flatMap(({ id, message }, i) => {
        const feature = plan.features.find((f) => f.id === id)
        if (!feature) return []
        const open = (reveal: boolean) => () => {
          goTo('plan', { reveal })
          choose({ id }, roundabout(feature))
        }
        return [{ id: id + '/' + i, name: planTitle(feature), message, show: open(false), open: open(true) }]
      }),
  },
]

export function planSelection({ plan, chosen, act, choose }: PlanContext): Selection | undefined {
  const { id, building, corner } = chosen
  if (building) return { name: buildingNames[building] ?? 'Building ' + building, clear: () => choose() }
  const feature = plan.features.find((f) => f.id === id)
  if (!feature) return undefined
  const { shape } = feature
  return {
    name: planTitle(feature),
    spot: () => ({ at: (corner && cornerAt(shape, corner)) ?? middleOf(feature) }),
    show: () => choose({ id: feature.id, corner }, roundabout(feature)),
    remove: () => {
      if (!corner) {
        act({ edit: (now) => removeFeature(now, feature.id) })
        return choose()
      }
      if (!canRemoveCorner(shape, corner)) return
      act({ edit: (now) => reshape(now, feature.id, (own) => removeCorner(own, corner)) })
      choose({ id: feature.id })
    },
    nudge: (east, north) =>
      act({ field: 'nudge ' + feature.id, edit: (now) => nudgePlan(now, feature.id, corner, [east, north]) }),
    // The corner first, and then what it is of.
    clear: () => choose(corner ? { id: feature.id } : undefined),
  }
}
