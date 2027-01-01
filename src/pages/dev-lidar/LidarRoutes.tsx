import { lazy, Suspense, useState } from 'react'
import { Outlet } from 'react-router-dom'
import type { WorkflowOptions, AnalysisMode } from './analysisWorkflows'
import { ToolState } from '@/lib/state/web/ToolState'
import type { RasterKey } from './types'
import type { LidarToolId } from './workspaceTools'
import type { StandOverlays } from './stand/modes'

// Keep only navigation preferences while the map workspace is unmounted. The import
// session owns its files independently. Products, renderers and fetches belong to a tool.
export interface LidarPreferences {
  remembered: Map<string, WorkflowOptions>
  lastModes: Map<LidarToolId, AnalysisMode>
  focus: { index: number; revision: number; center?: [number, number]; zoom?: number }
  labels: boolean
  raster: RasterKey
  panelOpen: boolean
  treeView: 'top' | '3d'
  transectWidth: number
  /** The stand map's choices from its Layers list, so they are still on after a visit to the 3D explorer. */
  pinned: readonly AnalysisMode[]
  overlays: StandOverlays
  plotsVisible: boolean
}

function createRouteMemory() {
  let saved: LidarPreferences | undefined
  return {
    read: () => saved,
    save: (preferences: LidarPreferences) => {
      saved = preferences
    },
  }
}
export type LidarRouteMemory = ReturnType<typeof createRouteMemory> | null

export function LidarRouteSession() {
  const [preferences] = useState(createRouteMemory)
  // One registry across the nested tools keeps private files and basemap choices
  // available during navigation and releases them when the LiDAR session ends.
  return (
    <ToolState>
      <Outlet context={preferences} />
    </ToolState>
  )
}

const Library = lazy(() => import('./LidarLanding'))
const Explorer = lazy(() => import('./LidarExplorerRoute'))

export function LidarEntryRoute({ explorer = false }: { explorer?: boolean }) {
  return (
    <Suspense
      key={explorer ? 'explorer' : 'library'}
      fallback={
        <p role="status" className="p-4 text-sm">
          {explorer ? 'Opening the 3D explorer…' : 'Opening LiDAR tools…'}
        </p>
      }
    >
      {explorer ? <Explorer /> : <Library />}
    </Suspense>
  )
}
