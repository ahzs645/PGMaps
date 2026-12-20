import type { ToolbarAction } from '@/components/ui/responsive-toolbar'
import { useState, type Dispatch, type SetStateAction } from 'react'
import { X } from 'lucide-react'
import { type MapRef } from '@/components/ui/map'
import { type MapLayerSwitch } from '@/components/map-layers/LayerTree'
import { IMAGERY_BASEMAPS } from '@/components/ui/map-satellite-imagery'
import { DashboardMapTools } from '@/components/map/DashboardMapTools'
import { officeColors, officeName, quarterColors, type Office } from './data'

export const defaults = { offices: true, areas: true, blocks: true, labels: true, legend: true }
type Visibility = typeof defaults
export type Basemap = 'map' | 'topo' | 'satellite'

export function MapTools({
  tableAction,
  offices,
  areaCount,
  map,
  fit,
  visibility,
  setVisibility,
  basemap,
  setBasemap,
}: {
  tableAction?: ToolbarAction
  offices: Office[]
  areaCount: number
  map: MapRef | null
  fit: () => void
  visibility: Visibility
  setVisibility: Dispatch<SetStateAction<Visibility>>
  basemap: Basemap
  setBasemap: (next: Basemap) => void
}) {
  const [panelOpen, setPanelOpen] = useState(false)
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
  return (
    <>
      <DashboardMapTools
        map={map}
        tableAction={tableAction}
        eyebrow="Ministry of Forests · BCTS"
        groupName="BC Timber Sales"
        layers={layers}
        basemaps={[...IMAGERY_BASEMAPS, { value: 'topo', label: 'Topographic' }]}
        basemap={basemap}
        setBasemap={(next) => setBasemap(next as Basemap)}
        fit={fit}
        fitLabel="Fit filtered blocks"
        onPanelChange={setPanelOpen}
        layersFooter={
          <>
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
        }
      />
      {visibility.legend && visibility.blocks && !panelOpen && (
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
