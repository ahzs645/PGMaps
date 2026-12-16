import { useState, useRef, type ReactNode, type Dispatch, type SetStateAction } from 'react'
import { Bookmark, Layers, LocateFixed, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { type MapRef } from '@/components/ui/map'
import { MapFloatingPanel } from '@/components/ui/map-overlays'
import { MapPopupCard } from '@/components/ui/map-popup-card'
import {
  BaseMapGroup,
  LayerSwitchGroup,
  LayersHideAllButton,
  setLayersShown,
  type MapLayerSwitch,
} from '@/components/map-layers/LayerTree'
import { IMAGERY_BASEMAPS } from '@/components/ui/map-satellite-imagery'
import { useDismissLayer } from '@/components/ui/dismiss-layer'
import { ResultRow } from '@/components/ui/result-list'
import { officeColors, officeName, quarterColors, type Office } from './data'

export const defaults = { offices: true, areas: true, blocks: true, labels: true, legend: true }
type Visibility = typeof defaults
export type Basemap = 'map' | 'topo' | 'satellite'
type BookmarkView = { center: [number, number]; zoom: number; name: string }

export function MapTools({
  tableButton,
  offices,
  areaCount,
  map,
  fit,
  visibility,
  setVisibility,
  basemap,
  setBasemap,
}: {
  tableButton: ReactNode
  offices: Office[]
  areaCount: number
  map: MapRef | null
  fit: () => void
  visibility: Visibility
  setVisibility: Dispatch<SetStateAction<Visibility>>
  basemap: Basemap
  setBasemap: (next: Basemap) => void
}) {
  const [panel, setPanel] = useState<'layers' | 'bookmarks' | null>(null)
  const [views, setViews] = useState<BookmarkView[]>([])
  const [name, setName] = useState('')
  const toolbar = useRef<HTMLDivElement>(null)
  const floating = useRef<HTMLDivElement>(null)
  useDismissLayer({ open: !!panel, layer: floating, inside: [toolbar], onDismiss: () => setPanel(null) })
  const layers: MapLayerSwitch[] = (
    [
      ['blocks', 'Scheduled blocks', 'Quarter-coloured dots and block polygons'],
      ['offices', 'Business areas', 'BC Timber Sales office boundaries'],
      ['areas', 'Operating areas', 'Operating area boundaries'],
      ['labels', 'Map labels', 'Business codes, area names or block identifiers'],
      ['legend', 'Quarter legend', 'Colour key for scheduled quarters'],
    ] as const
  ).map(([key, name, description]) => ({
    key,
    name,
    description,
    visible: visibility[key],
    status: key === 'offices' ? String(offices.length) : key === 'areas' ? String(areaCount) : undefined,
    onVisibleChange: (visible) => setVisibility((previous) => ({ ...previous, [key]: visible })),
  }))
  const shown = layers.some((layer) => layer.visible)
  return (
    <>
      <MapFloatingPanel position="top-left">
        <div ref={toolbar} className="flex gap-1 rounded-lg border bg-background p-0.5 shadow-sm">
          <Button
            size="field"
            variant="ghost"
            className="gap-1 px-2"
            aria-pressed={panel === 'layers'}
            onClick={() => setPanel(panel === 'layers' ? null : 'layers')}
          >
            <Layers className="size-4" />
            Layers
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="size-8 p-0"
            aria-label="Map bookmarks"
            title="Map bookmarks"
            aria-pressed={panel === 'bookmarks'}
            onClick={() => setPanel(panel === 'bookmarks' ? null : 'bookmarks')}
          >
            <Bookmark className="size-4" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="size-8 p-0"
            aria-label="Fit filtered blocks"
            title="Fit filtered blocks"
            onClick={fit}
          >
            <LocateFixed className="size-4" />
          </Button>
          {tableButton}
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
              eyebrow={panel === 'layers' ? 'Ministry of Forests · BCTS' : undefined}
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
                    <LayerSwitchGroup name="BC Timber Sales" layers={layers} icon={<Layers className="size-4" />} />
                    <BaseMapGroup
                      basemap={{
                        options: [...IMAGERY_BASEMAPS, { value: 'topo', label: 'Topographic' }],
                        value: basemap,
                        onChange: (next) => setBasemap(next as Basemap),
                      }}
                    />
                  </ul>
                  {visibility.offices && offices.length > 0 && (
                    <details>
                      <summary className="cursor-pointer font-medium">Business area legend</summary>
                      <ul className="mt-2 space-y-1.5">
                        {[...offices]
                          .sort((a, b) => officeName(a.properties).localeCompare(officeName(b.properties)))
                          .map(({ properties: p }) => (
                            <li key={p.OBJECTID} className="flex items-center gap-2">
                              <span
                                className="size-3 rounded-sm border"
                                style={{ backgroundColor: officeColors[p.BUSINESS_AREA_DIVISION_CODE] }}
                              />
                              <span>
                                {p.BUSINESS_AREA_DIVISION_CODE} · {officeName(p)}
                              </span>
                            </li>
                          ))}
                      </ul>
                    </details>
                  )}
                  <p className="text-muted-foreground">
                    Zoom in to see operating areas and individual block boundaries. Dots show approximate block
                    locations.
                  </p>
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
      {visibility.legend && visibility.blocks && !panel && (
        <div
          className="absolute bottom-[calc(var(--map-bottom-left-controls-height,0px)+3rem)] left-3 z-10 flex items-center gap-3 rounded-md border bg-background/95 px-2 py-1.5 text-xs shadow-sm"
          aria-label="Sale quarter legend"
        >
          {Object.entries(quarterColors).map(([label, color]) => (
            <span key={label} className="flex items-center gap-1">
              <span className="size-2.5 rounded-full" style={{ backgroundColor: color }} />
              {label}
            </span>
          ))}
          <button
            title="Hide legend"
            aria-label="Hide legend"
            onClick={() => setVisibility({ ...visibility, legend: false })}
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}
    </>
  )
}
