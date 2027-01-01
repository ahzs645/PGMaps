import { regionalLayers } from './regional/layers'
import { StandLayersSection, StandPlotsSection } from './stand/StandSidebar'
import { SelectField } from '@/components/ui/form-field'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { SidebarSection } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { ToggleRow } from '@/components/ui/toggle-row'
import type { ColorSchemeType } from 'maplibre-gl-lidar'
import { ImageryProvenance } from './ImageryProvenance'
import type { RasterPreview, RasterKey } from './types'
import type { LidarController } from './useLidarWorkspace'

export function LidarMapSettings({
  controller,
  openPlot,
}: {
  controller: LidarController
  openPlot: (id: string) => void
}) {
  const {
    summary,
    tool,
    basemap,
    surfaceOpacity,
    setSurfaceOpacity,
    raster,
    selectRaster,
    color,
    setColor,
    openTools,
    go,
  } = controller
  if (!summary) return null
  return (
    <>
      <StandLayersSection controller={controller} />
      <StandPlotsSection openPlot={openPlot} />
      <SidebarSection
        title="Map context"
        actions={
          <InfoTip label="About the map context">
            {basemap === 'map'
              ? 'The app’s map: roads, buildings and labels from OpenStreetMap. Building footprints are context, not verified building truth.'
              : basemap === 'satellite'
                ? 'Esri satellite/aerial imagery under the map’s labels. Hide the surface with the eye button on the map to see imagery beneath candidate features.'
                : 'A plain background, to isolate the measured data.'}{' '}
            Change the basemap, its labels and the regional hillshade with the Basemap button on the map.
          </InfoTip>
        }
      >
        <div className="space-y-2">
          <NumericRangeField
            className="text-xs"
            label="Surface opacity"
            min={0}
            max={1}
            step={0.05}
            value={surfaceOpacity}
            display={`${Math.round(surfaceOpacity * 100)}%`}
            onChange={setSurfaceOpacity}
          />
        </div>
        {basemap === 'satellite' && <ImageryProvenance bounds={summary.bounds_wgs84} />}
      </SidebarSection>
      {controller.regionalAvailable && (
        <SidebarSection title="FAIB-style products">
          <SelectField
            label="Regional surface"
            value={controller.regional?.id ?? ''}
            onChange={(e) => controller.selectRegional(e.target.value)}
          >
            <option value="">Use local surface</option>
            {[1, 20].map((r) => (
              <optgroup key={r} label={r === 1 ? '1 m surfaces' : '20 m forestry metrics'}>
                {regionalLayers
                  .filter((l) => l.resolution === r)
                  .map((layer) => (
                    <option value={layer.id} key={layer.id}>
                      {layer.title} · {layer.id}
                    </option>
                  ))}
              </optgroup>
            ))}
          </SelectField>
          <p className="mt-2 text-[10px] leading-4 text-muted-foreground">
            Experimental PGMaps estimates for 093G086444 · BC Albers (EPSG 3153). Transparent cells have no data. Field
            validation is pending. Their treetops are in the layers list.
          </p>
        </SidebarSection>
      )}
      <SidebarSection
        title="Processed surface"
        actions={
          <InfoTip label="About the processed surfaces">
            Choose which surface the map draws. The eye button on the map shows or hides it without hiding candidates.
          </InfoTip>
        }
      >
        <div className="space-y-1" role="group" aria-label="Processed surface">
          {(Object.entries(summary.rasters) as [RasterKey, RasterPreview][])
            .filter(([key]) => key !== 'crowns' || tool?.id === 'trees' || tool?.id === 'stand')
            .map(([key, layer]) => (
              <ToggleRow
                key={key}
                active={!controller.regional && raster === key}
                tone="emerald"
                label={layer.title}
                onClick={() => selectRaster(key)}
              />
            ))}
        </div>
      </SidebarSection>
      <SidebarSection
        title="GeoLibre point cloud"
        actions={
          <InfoTip label="About the point cloud">
            84.6 million source points with a display budget of 750,000. Drag to pan; right-drag to orbit. Colours,
            point size and classes are in the Point cloud panel, which also opens from its button on the map toolbar.
          </InfoTip>
        }
      >
        <SelectField label="Point colour" value={color} onChange={(e) => setColor(e.target.value as ColorSchemeType)}>
          <option value="elevation">Absolute elevation</option>
          <option value="intensity">Intensity</option>
          <option value="classification">Source classification</option>
        </SelectField>
        <Button className="mt-2 w-full" size="sm" variant="outline" onClick={openTools}>
          Show 3D points and their panel
        </Button>
      </SidebarSection>
      <SidebarSection
        title="Jump to a place"
        actions={
          <InfoTip label="About these places">The crosshair button on the map returns to the whole tile.</InfoTip>
        }
      >
        <div className="flex flex-wrap gap-2">
          {summary.highlights.map((place, i) => (
            <Button key={place.label} variant="outline" size="sm" onClick={() => go(i)} title={place.note}>
              {place.label}
            </Button>
          ))}
        </div>
      </SidebarSection>
    </>
  )
}
