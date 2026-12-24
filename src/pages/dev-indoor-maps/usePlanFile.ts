import { useAtomSet, useAtomValue } from '@effect/atom-react'
import { downloadText } from '@/lib/download'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun, useRead } from '@/lib/state/web/hooks'
import { plural, type EditorFile } from './EditorChanges'
import { countOf, redoesPlan, undoesPlan } from './planDraft'
import { formatPlanChanges, readPlanFile, takePlan, type IncomingPlan } from './planFile'
import { formatPlan, type CampusPlan } from './planLayers'
import {
  planAtom,
  planIdle,
  planOpenAtom,
  planPreviewAtom,
  planPreviewIdle,
  savePlanAtom,
  type PlanAct,
} from './state/plan'
import { letGo, planToolAtom } from './state/planTool'

/** The campus plan's file and its commands, with one of its own: a file of the changes alone. */
export type PlanFile = EditorFile & { downloadChanges: () => void }

/** Undefined until it is read, which waits until its step is opened or there are changes to it. */
export function usePlanFile(): PlanFile | undefined {
  const open = useAtomValue(planOpenAtom)
  const { data: desk } = useRead(open ? planAtom : planIdle)
  const { data: preview } = useRead(open ? planPreviewAtom : planPreviewIdle)
  const act = useAtomSet(planAtom)
  const setTool = useAtomSet(planToolAtom)
  const [result, save] = useOwnedRun(savePlanAtom)
  if (!desk || !preview) return undefined
  const { history, plan, hash, file, kept } = desk
  const { changes } = preview
  return {
    count: countOf(changes),
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    undoes: undoesPlan(history),
    redoes: redoesPlan(history),
    undo: () => act('undo'),
    redo: () => act('redo'),
    discarded: 'The plan’s layers go back to how the project has them.',
    discard: () => act({ edit: () => file }),
    blocked: false,
    save: () => save({ hash, plan }),
    saving: result.waiting,
    saved: settledSuccess(result),
    failure: failureText(result, 'The project was not saved.'),
    download: () => downloadText(formatPlan(plan), 'campus-plan.json', 'application/geo+json'),
    downloadChanges: () =>
      downloadText(formatPlanChanges(changes), 'campus-plan-changes.geojson', 'application/geo+json'),
    accept: '.json,.geojson,application/json,application/geo+json',
    take: async (chosen) => {
      const { name } = chosen
      let value: unknown
      try {
        value = JSON.parse(await chosen.text())
      } catch {
        throw Error(name + ' is not a GeoJSON file.')
      }
      const { incoming, faults } = readPlanFile(value)
      const bring = () => bringIn(plan, act, name, incoming)
      setTool((now) => ({
        ...letGo(now),
        // The panel lists them, and offers the rest.
        faults: faults.length
          ? { name, list: faults, count: incoming.features.length, rest: () => void bring() }
          : undefined,
      }))
      return faults.length ? undefined : bring()
    },
    kept,
  }
}

/** Puts what another file has over what is here, and says what it did. */
function bringIn(plan: CampusPlan, act: (act: PlanAct) => void, name: string, incoming: IncomingPlan) {
  const { plan: next, added, changed, removed } = takePlan(plan, incoming)
  if (!added && !changed && !removed) return name + ' has nothing that differs from the plan here.'
  act({ edit: () => next })
  const did = [added && added + ' added', changed && changed + ' changed', removed && removed + ' removed']
  return plural(added + changed + removed, 'change') + ': ' + did.filter(Boolean).join(', ') + '. Undo goes back.'
}
