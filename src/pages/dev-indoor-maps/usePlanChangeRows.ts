import { useAtomSet, useAtomValue } from '@effect/atom-react'
import { useRead } from '@/lib/state/web/hooks'
import { buildingNames } from './campusPage'
import { changeWords } from './PlanEditor'
import { planTitle, revertBuilding, revertFeature } from './planDraft'
import { roundabout } from './planOutline'
import { planAtom, planIdle, planOpenAtom, planPreviewAtom, planPreviewIdle } from './state/plan'
import { usePlanActions } from './usePlanActions'

export type PlanChangeRow = {
  key: string
  title: string
  note: string
  onOpen?: () => void
  onRevert: () => void
}
/** What has changed in the campus plan, for the list of every step's changes. */
export function usePlanChangeRows(onStep: () => void): PlanChangeRow[] {
  const open = useAtomValue(planOpenAtom)
  const { data: desk } = useRead(open ? planAtom : planIdle)
  const { data: preview } = useRead(open ? planPreviewAtom : planPreviewIdle)
  const act = useAtomSet(planAtom)
  const { choose } = usePlanActions()
  if (!desk || !preview) return []
  const { features, buildings } = preview.changes
  return [
    ...features.map((change) => {
      const { id, was, now } = change
      return {
        key: id,
        title: planTitle((now ?? was)!),
        note: changeWords(change),
        onOpen:
          now &&
          (() => {
            onStep()
            choose({ id }, roundabout(now))
          }),
        onRevert: () => act({ edit: (plan) => revertFeature(plan, desk.file, id) }),
      }
    }),
    ...buildings.map(({ id, parts }) => ({
      key: 'building ' + id,
      title: buildingNames[id] ?? 'Building ' + id,
      note: 'Changed ' + parts,
      onOpen: () => {
        onStep()
        choose({ building: id })
      },
      onRevert: () => act({ edit: (plan) => revertBuilding(plan, desk.file, id) }),
    })),
  ]
}
