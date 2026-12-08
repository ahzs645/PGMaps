import { createContext, useContext } from 'react'
import type { LayerGalleryState } from '@/components/layer-gallery/useLayerGallery'
import type { Basemap } from './basemaps'
import type { LidarToolId } from './workspaceTools'

/** What every LiDAR tool's sidebar header and map controls need from the workspace around them. */
export interface LidarFrame {
  toolId: LidarToolId
  basemap: Basemap
  setBasemap: (basemap: Basemap) => void
  /** Raise every LiDAR map onto the app's light regional terrain (`RegionalTerrain`). */
  terrain3d: boolean
  setTerrain3d: (terrain3d: boolean) => void
  /** Reference layers from the layer gallery, on every LiDAR map (docs/layer-gallery.md); kept in this browser. */
  gallery: LayerGalleryState
  openTool: (id: LidarToolId | undefined) => void
}

const LidarFrameContext = createContext<LidarFrame | null>(null)
export const LidarFrameProvider = LidarFrameContext.Provider

/** The workspace's frame, or `null` outside the LiDAR workspace (a test, a fixture page). */
export function useLidarFrame() {
  return useContext(LidarFrameContext)
}
