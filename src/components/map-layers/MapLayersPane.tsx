/**
 * A map's Layers pane (docs/shared-ui.md, **Layers lists**): the task pane titled *Layers*, *Hide all* in its title bar over the
 * switches the list holds, and the list's groups (`BaseMapGroup`, `GalleryLayerGroup`, a page's own `LayerBranch`
 * groups). A page whose list holds more (the road designer's project layers) builds its pane from the same pieces.
 */
import type { ReactNode } from 'react'
import { RibbonTaskPane } from '@/components/interfaces/RibbonTaskPane'
import {
  LayerListProvider,
  LayersHideAllButton,
  baseMapSwitch,
  setLayersShown,
  type BasemapChoice,
  type MapLayerSwitch,
} from './LayerTree'

export function MapLayersPane({
  onClose,
  label = 'Map layers',
  overlays = [],
  basemap,
  baseLayers = [],
  top,
  children,
  testId,
}: {
  onClose: () => void
  /** The list's accessible name. */
  label?: string
  /** Everything over the base map *Hide all* switches (an `alone` switch is shown again only by its own eye). */
  overlays?: readonly MapLayerSwitch[]
  /** The base map, switched by *Hide all* too when it can be hidden. */
  basemap?: BasemapChoice
  baseLayers?: readonly MapLayerSwitch[]
  /** Above the list: what the map adds layers from, a note. */
  top?: ReactNode
  /** The list's groups, each an `<li>`. */
  children: ReactNode
  testId?: string
}) {
  const base = baseMapSwitch(basemap, baseLayers)
  const switchable = overlays.filter((layer) => !layer.unavailable)
  const shown = base.shown || switchable.some((layer) => layer.visible)
  const count = base.count + switchable.length
  return (
    <RibbonTaskPane
      title="Layers"
      onClose={onClose}
      actions={
        count > 0 && (
          <LayersHideAllButton
            shown={shown}
            onToggle={(visible) => {
              setLayersShown(overlays, visible)
              base.set(visible)
            }}
            hideTitle="Hide every layer on the map"
            showTitle="Show the layers again; gallery layers you turned on yourself stay off"
          />
        )
      }
    >
      <div className="space-y-3 p-3" data-testid={testId}>
        {top}
        <LayerListProvider value={[...baseLayers, ...overlays]}>
          <ul aria-label={label} className="rounded-md border p-1">
            {children}
          </ul>
        </LayerListProvider>
      </div>
    </RibbonTaskPane>
  )
}
