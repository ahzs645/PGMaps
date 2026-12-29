import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type RefObject,
} from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { PlanWorkspaceContext, type WorkspaceTool } from '@/components/forestry/PlanWorkspace'
import { MapCarrier, type CarriedMapProps } from '@/components/ui/map-carrier'
import { Button } from '@/components/ui/button'
import { MapLoader } from '@/components/ui/map-loader'
import { automaticLookups } from '../lookupSetting'
import { setWorkspaceMode, useWorkspaceMode } from './mode'

export type OpenTool = RefObject<RefObject<WorkspaceTool> | null>

function BarUnavailable() {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 border-b px-3 py-2 text-xs">
      The workspace bar could not load. The tools still work on their own.
      <Button size="xs" variant="outline" onClick={() => setWorkspaceMode(false)}>
        Use separate tools
      </Button>
    </div>
  )
}
// It reads the saved plan, so it stays out of ordinary visits and must never take an offline tool down with it.
const WorkspaceBar = lazy(() => import('./WorkspaceBar').catch(() => ({ default: BarUnavailable })))
// Without it every tool has a map of its own, as it does outside the workspace.
const WorkspaceMap = lazy(() =>
  import('./WorkspaceMap').then(
    (m) => ({ default: m.WorkspaceMap as ComponentType }),
    () => ({ default: (() => null) as ComponentType }),
  ),
)
const MapSlot = lazy(() =>
  import('./WorkspaceMap').then(
    (m) => ({ default: m.WorkspaceMapSlot as ComponentType<CarriedMapProps> }),
    () => import('@pgmaps/geo-toolkit/map/map').then((m) => ({ default: m.Map as ComponentType<CarriedMapProps> })),
  ),
)
const carryMap = (props: CarriedMapProps) => (
  <Suspense fallback={<div className="h-full w-full bg-muted" />}>
    <MapSlot {...props} />
  </Suspense>
)

/**
 * Every forestry page, on its own or as one workspace. The tree is the same either way, so switching
 * never reopens the tool on screen.
 */
export function WorkspaceMode() {
  const on = useWorkspaceMode()
  const open = useRef<RefObject<WorkspaceTool> | null>(null)
  const [reported, setReported] = useState<string | null>(null)
  const attach = useCallback((tool: RefObject<WorkspaceTool>) => {
    open.current = tool
    return () => {
      if (open.current === tool) open.current = null
    }
  }, [])
  const workspace = useMemo(
    () => (on ? { autoOpen: automaticLookups, attach, report: setReported } : null),
    [on, attach],
  )
  return (
    <PlanWorkspaceContext.Provider value={workspace}>
      <MapCarrier.Provider value={on ? carryMap : null}>
        <div className={on ? 'flex h-full flex-col' : 'contents'}>
          {on && (
            <Suspense fallback={<div className="h-24 shrink-0 border-b md:h-12" />}>
              <WorkspaceBar open={open} reported={reported} />
            </Suspense>
          )}
          {/* The bar takes the row under the site's floating phone buttons, so a tool no longer clears them itself. */}
          <div
            className={
              on
                ? 'min-h-0 flex-1 overflow-auto [--app-navbar-offset:calc(0.375rem-env(safe-area-inset-top))] [--map-mobile-toolbar-height:0px] [--pgmaps-toolbar-top:0.75rem]'
                : 'contents'
            }
          >
            <Suspense
              fallback={
                <div className="relative h-full min-h-64 bg-background">
                  <MapLoader label="Opening tool" />
                </div>
              }
            >
              <Outlet />
            </Suspense>
          </div>
        </div>
        {on && (
          <Suspense fallback={null}>
            <WorkspaceMap />
          </Suspense>
        )}
      </MapCarrier.Provider>
    </PlanWorkspaceContext.Provider>
  )
}

/** `/dev/forestry/workspace`: turns the workspace on in this browser tab and opens its Plan. */
export function EnterWorkspace() {
  useEffect(() => setWorkspaceMode(true), [])
  return <Navigate to="/dev/forestry" replace />
}
