import { lazy, Suspense, useEffect, useState } from 'react'
import { WorkspaceKitProvider } from '@/components/interfaces/workspaceKit'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useOfflineTool } from '@/lib/offline/offlineTools'
import {
  loadPlanningLayouts,
  PLANNING_KIT,
  planningInterfaces,
  type PlanningInterface,
} from './block-planning/interface/layouts'
import { emptyPlan, type Plan } from './block-planning/plan'
import { loadWorkspace, initialProject, type ProjectInfo } from './block-planning/store'
import type { PlanRoad } from '@/components/forestry/PlanBlockOffer'
import { projectRoads } from './forestry-plan/selection'
import { installPacks } from '../lib/legal/library'

const BlockPlanner = lazy(() => import('./block-planning/BlockPlanner'))

type Opening = {
  layouts: PlanningInterface[]
  initial: PlanningInterface
  fallback: boolean
  project: ProjectInfo
  plan: Plan
  roads: PlanRoad[]
  notes: string[]
  storageBroken: boolean
}

/**
 * Opens the block planner straight into the interface last chosen (or the one a link names) with
 * the plan kept in this browser, as road design and visual quality open theirs.
 */
export default function BlockPlanningWorkspace() {
  useDocumentTitle('Block planning · PGMaps')
  useOfflineTool('block-planning')
  const [opening, setOpening] = useState<Opening | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    async function restore() {
      try {
        const stored = await loadWorkspace()
        if (stored.unreadable) throw Error(stored.unreadable.message)
        if (stored.plan.packs.length) await installPacks(stored.plan.packs)
        return {
          project: stored.project,
          plan: stored.plan,
          roads: projectRoads(stored.roads, stored.rows),
          notes: stored.notes,
          storageBroken: false,
        }
      } catch (e) {
        return {
          project: initialProject,
          plan: emptyPlan(),
          roads: [],
          notes: [
            `The plan kept in this browser could not be opened: ${e instanceof Error ? e.message : 'unreadable'}.`,
          ],
          storageBroken: true,
        }
      }
    }
    void Promise.all([loadPlanningLayouts(controller.signal), restore()]).then(([{ layouts, fallback }, restored]) => {
      if (controller.signal.aborted) return
      const id = planningInterfaces.initialInterfaceId(
        layouts,
        window.location.search,
        planningInterfaces.readStoredInterface(),
      )
      setOpening({ ...restored, layouts, initial: layouts.find((l) => l.id === id) ?? layouts[0], fallback })
    })
    return () => controller.abort()
  }, [])
  const loading = (
    <p className="p-6" role="status">
      Opening block planning…
    </p>
  )
  return (
    <div className="h-full">
      {opening ? (
        <Suspense fallback={loading}>
          <WorkspaceKitProvider kit={PLANNING_KIT}>
            <BlockPlanner
              layouts={opening.layouts}
              initialInterface={opening.initial}
              layoutsFallback={opening.fallback}
              initialProject={opening.project}
              initialPlan={opening.plan}
              initialRoads={opening.roads}
              initialNotes={opening.notes}
              storageBroken={opening.storageBroken}
            />
          </WorkspaceKitProvider>
        </Suspense>
      ) : (
        loading
      )}
    </div>
  )
}
