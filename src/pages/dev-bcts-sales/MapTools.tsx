import { useState } from 'react'
import { Bookmark, Layers, LocateFixed, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { type MapRef } from '@/components/ui/map'
import { MapFloatingPanel } from '@/components/ui/map-overlays'
import { MapPopupCard } from '@/components/ui/map-popup-card'
import { ToggleRow } from '@/components/ui/toggle-row'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ResultRow } from '@/components/ui/result-list'
import { officeColors, officeName, quarterColors, type Office } from './data'

export const defaults = { offices: true, areas: true, blocks: true, labels: true, legend: true }
type Visibility = typeof defaults
export type Basemap = 'streets' | 'topo' | 'imagery'
type BookmarkView = { center: [number, number]; zoom: number; name: string }

export function MapTools({
  offices,
  areaCount,
  map,
  fit,
  visibility,
  setVisibility,
  basemap,
  setBasemap,
}: {
  offices: Office[]
  areaCount: number
  map: MapRef | null
  fit: () => void
  visibility: Visibility
  setVisibility: (next: Visibility) => void
  basemap: Basemap
  setBasemap: (next: Basemap) => void
}) {
  const [panel, setPanel] = useState<'layers' | 'bookmarks' | null>(null)
  const [views, setViews] = useState<BookmarkView[]>([])
  const [name, setName] = useState('')
  return (
    <>
      <MapFloatingPanel position="top-left" className="flex gap-1 rounded-lg border bg-background p-0.5 shadow-sm">
        <Button
          size="sm"
          variant="ghost"
          className="h-8 gap-1 px-2"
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
      </MapFloatingPanel>
      {panel && (
        <MapFloatingPanel
          position="top-left"
          z="activeOverlay"
          className="top-14 max-h-[calc(100%-4rem)] w-[min(18rem,calc(100%-4rem))] overflow-y-auto rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg"
        >
          <MapPopupCard
            eyebrow={panel === 'layers' ? 'Ministry of Forests · BCTS' : undefined}
            title={panel === 'layers' ? 'Map layers' : 'Map bookmarks'}
            onClose={() => setPanel(null)}
            closeLabel="Close map tools"
          >
            {panel === 'layers' ? (
              <>
                <SegmentedControl
                  label="Basemap"
                  size="sm"
                  value={basemap}
                  onChange={setBasemap}
                  options={[
                    { value: 'streets', label: 'Streets' },
                    { value: 'topo', label: 'Topo' },
                    { value: 'imagery', label: 'Imagery' },
                  ]}
                />
                {(
                  [
                    ['blocks', 'Scheduled blocks'],
                    ['offices', 'Business areas'],
                    ['areas', 'Operating areas'],
                    ['labels', 'Map labels'],
                    ['legend', 'Quarter legend'],
                  ] as const
                ).map(([key, label]) => (
                  <ToggleRow
                    key={key}
                    label={label}
                    trailing={key === 'offices' ? offices.length : key === 'areas' ? areaCount : undefined}
                    className="w-full"
                    active={visibility[key]}
                    tone="teal"
                    onClick={() => setVisibility({ ...visibility, [key]: !visibility[key] })}
                  />
                ))}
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
                  Zoom in to see operating areas and individual block boundaries. Dots show approximate block locations.
                </p>
              </>
            ) : (
              <>
                <form
                  className="flex gap-1"
                  onSubmit={(event) => {
                    event.preventDefault()
                    if (!map || !name.trim()) return
                    setViews([...views, { name: name.trim(), center: map.getCenter().toArray(), zoom: map.getZoom() }])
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
        </MapFloatingPanel>
      )}
      {visibility.legend && visibility.blocks && !panel && (
        <div
          className="absolute bottom-12 left-3 z-10 flex items-center gap-3 rounded-md border bg-background/95 px-2 py-1.5 text-xs shadow-sm"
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
