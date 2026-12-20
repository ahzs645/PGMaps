import { ResponsiveToolbar, type ToolbarAction } from '@/components/ui/responsive-toolbar'
import { useRef, useState, type ReactNode } from 'react'
import { Bookmark, Layers, LocateFixed, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { type MapRef } from '@/components/ui/map'
import { MapFloatingPanel } from '@/components/ui/map-overlays'
import { MapPopupCard } from '@/components/ui/map-popup-card'
import {
  BaseMapGroup,
  LayerSwitchGroup,
  LayersHideAllButton,
  setLayersShown,
  type BasemapChoice,
  type MapLayerSwitch,
} from '@/components/map-layers/LayerTree'
import { useDismissLayer } from '@/components/ui/dismiss-layer'
import { ResultRow } from '@/components/ui/result-list'

export type DashboardBasemapOption = BasemapChoice['options'][number]

type BookmarkView = { center: [number, number]; zoom: number; name: string }

/**
 * The toolbar of a dashboard map (the BCTS schedule, the air-quality dashboard): Layers with the shared
 * tree and basemap group, in-page bookmarks, a fit button and the table button, in one top-left bar. A
 * page hands its layer switches, basemaps and fit; legends and notes it needs go in `layersFooter`.
 * Bookmarks live for the session on the page, as the source dashboards' did.
 */
export function DashboardMapTools({
  map,
  tableAction,
  eyebrow,
  groupName,
  groupIcon = <Layers className="size-4" />,
  layers,
  basemaps,
  basemap,
  setBasemap,
  fit,
  fitLabel,
  layersFooter,
  onPanelChange,
}: {
  map: MapRef | null
  tableAction?: ToolbarAction
  /** Small heading over the Layers card, such as the publisher. */
  eyebrow?: string
  groupName: string
  groupIcon?: ReactNode
  layers: MapLayerSwitch[]
  basemaps: readonly DashboardBasemapOption[]
  basemap: string
  setBasemap: (next: string) => void
  fit: () => void
  fitLabel: string
  layersFooter?: ReactNode
  /** Told when the Layers or Bookmarks card opens or closes, so a page can hide a legend under it. */
  onPanelChange?: (open: boolean) => void
}) {
  const [panel, setPanelState] = useState<'layers' | 'bookmarks' | null>(null)
  const setPanel = (next: 'layers' | 'bookmarks' | null) => {
    setPanelState(next)
    onPanelChange?.(next != null)
  }
  const [views, setViews] = useState<BookmarkView[]>([])
  const [name, setName] = useState('')
  const toolbar = useRef<HTMLDivElement>(null)
  const floating = useRef<HTMLDivElement>(null)
  useDismissLayer({ open: !!panel, layer: floating, inside: [toolbar], onDismiss: () => setPanel(null) })
  const shown = layers.some((layer) => layer.visible)
  return (
    <>
      <MapFloatingPanel position="top-left" className="pointer-events-none w-[min(21rem,calc(100%-4rem))]">
        <div ref={toolbar}>
          <ResponsiveToolbar
            label="Dashboard map actions"
            moreLabel="More map actions"
            size="field"
            tight
            className="[&>button]:pointer-events-auto"
            actions={[
              tableAction,
              {
                id: 'layers',
                label: 'Layers',
                icon: Layers,
                pressed: panel === 'layers',
                iconOrder: 3,
                onSelect: () => setPanel(panel === 'layers' ? null : 'layers'),
              },
              {
                id: 'bookmarks',
                label: 'Map bookmarks',
                icon: Bookmark,
                pressed: panel === 'bookmarks',
                iconOrder: 1,
                menuOrder: 4,
                onSelect: () => setPanel(panel === 'bookmarks' ? null : 'bookmarks'),
              },
              { id: 'fit', label: fitLabel, icon: LocateFixed, iconOrder: 2, menuOrder: 5, onSelect: fit },
            ]}
          />
        </div>
      </MapFloatingPanel>
      {panel && (
        <MapFloatingPanel
          position="top-left"
          z="activeOverlay"
          className="top-14 max-h-[calc(100%-4rem)] w-[min(18rem,calc(100%-4rem))] overflow-y-auto rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg"
        >
          <div ref={floating} data-floating-layer>
            <MapPopupCard
              eyebrow={panel === 'layers' ? eyebrow : undefined}
              title={panel === 'layers' ? 'Map layers' : 'Map bookmarks'}
              onClose={() => setPanel(null)}
              closeLabel="Close map tools"
            >
              {panel === 'layers' ? (
                <>
                  <div className="flex justify-end">
                    <LayersHideAllButton
                      shown={shown}
                      onToggle={(visible) => setLayersShown(layers, visible)}
                      hideTitle="Hide dashboard layers"
                      showTitle="Show dashboard layers"
                    />
                  </div>
                  <ul aria-label="Map layers">
                    <LayerSwitchGroup name={groupName} layers={layers} icon={groupIcon} />
                    <BaseMapGroup basemap={{ options: [...basemaps], value: basemap, onChange: setBasemap }} />
                  </ul>
                  {layersFooter}
                </>
              ) : (
                <>
                  <form
                    className="flex gap-1"
                    onSubmit={(event) => {
                      event.preventDefault()
                      if (!map || !name.trim()) return
                      setViews([
                        ...views,
                        { name: name.trim(), center: map.getCenter().toArray(), zoom: map.getZoom() },
                      ])
                      setName('')
                    }}
                  >
                    <input
                      aria-label="Bookmark name"
                      className="min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
                      placeholder="Name this view"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                    <Button disabled={!name.trim()} size="sm">
                      Save
                    </Button>
                  </form>
                  <p className="text-muted-foreground">Saved for this session on the page.</p>
                  {views.map((view, i) => (
                    <div key={i} className="flex items-center">
                      <ResultRow
                        title={view.name}
                        className="min-w-0"
                        onClick={() => {
                          map?.jumpTo(view)
                          setPanel(null)
                        }}
                      />
                      <Button
                        aria-label={`Remove ${view.name}`}
                        variant="ghost"
                        size="sm"
                        onClick={() => setViews(views.filter((v) => v !== view))}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  ))}
                </>
              )}
            </MapPopupCard>
          </div>
        </MapFloatingPanel>
      )}
    </>
  )
}
