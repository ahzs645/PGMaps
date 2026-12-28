import { useAtom, useAtomValue } from '@effect/atom-react'
import { createContext, useContext } from 'react'
import type { LayerGalleryState } from '@/components/layer-gallery/useLayerGallery'
import type { Basemap } from './basemaps'
import { basemapAtom, lastShownBasemapAtom, layersPaneOpenAtom, terrain3dAtom, type LidarBasemap } from './state/frame'
import type { LidarToolId } from './workspaceTools'

/**
 * The handles every LiDAR tool's sidebar header and map controls need from the workspace around them.
 * The workspace's map choices (basemap, 3D terrain) are atoms (`state/frame.ts`), read through
 * `useLidarBasemap` and `useLidarTerrain3d` by the maps that draw them.
 */
export interface LidarFrame {
  toolId: LidarToolId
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

// The atom's type and the maps' `Basemap` are the same choice; this fails to compile if they part.
const sameChoice: [Basemap, LidarBasemap] extends [LidarBasemap, Basemap] ? true : never = true
void sameChoice

/** The workspace's basemap and its setter (`map` outside the workspace). */
export const useLidarBasemap = (): readonly [Basemap, (basemap: Basemap) => void] => useAtom(basemapAtom)

/** Whether every LiDAR map stands on the regional terrain, and its setter (off outside the workspace). */
export const useLidarTerrain3d = (): readonly [boolean, (on: boolean) => void] => useAtom(terrain3dAtom)

/** The workspace's 3D terrain choice, for a map that only follows it. */
export const useLidarTerrain3dOn = () => useAtomValue(terrain3dAtom)

/** The basemap last shown, for showing the basemap again after *None*. */
export const useLidarLastShownBasemap = () => useAtomValue(lastShownBasemapAtom)

/** Whether the workspace's Layers pane is open, and its setter. */
export const useLidarLayersPaneOpen = (): readonly [boolean, (open: boolean) => void] => useAtom(layersPaneOpenAtom)
