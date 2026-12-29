import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { openingView } from '@/lib/forestry/myDefaults/web'
import { fitMapToPoints, type LngLatPoint } from '@pgmaps/geo-toolkit/map/map-fit'
import { WORKSPACE_MAP_CONTROLS } from '@pgmaps/geo-toolkit/map/map-controls'
import { RasterViewLayer, useRasterView } from '@/components/raster-data/RasterViewLayer'
import { Map, useMap } from '@/components/ui/map'
import { keepsView } from '@/components/ui/map-carrier'
import { MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { LegendItem, MapLegendPanel } from '@/components/ui/map-panels'
import { MapSketch, type MapSketchController } from '@/components/ui/map-sketch'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { useViewWindowRead } from '@/components/ui/map-view-read'
import { StyledSelect } from '@/components/ui/styled-select'
import { DEFAULT_LOCALE } from '@/lib/format'
import {
  densityFillExpression,
  VOLUME_DENSITY_STYLE,
  VOLUME_UNKNOWN_COLOR,
} from '@/lib/forestry/timberVolume/densityClasses'
import { readVriForView, vriDensityFeatures } from '@/lib/forestry/timberVolume/vriArea'
import type { VriVolumeRules } from '@/lib/forestry/vriVolume'
import type { TimberVolumeState } from './useTimberVolume'

/** The heat map reads the inventory for the view from this zoom: a wider view is megabytes of stands. */
export const HEAT_MAP_MIN_ZOOM = 12
const AREA_COLOR = '#c2410c'
const PRINCE_GEORGE: [number, number] = [-122.81, 53.894]

const m3 = (v: number) => Math.round(v).toLocaleString(DEFAULT_LOCALE)
const standTip = (p: Record<string, unknown>) =>
  mapTooltipHtml({
    title: typeof p.density === 'number' ? `${m3(p.density)} m³/ha` : 'No volume at this utilization',
    lines: [
      String(p.status ?? ''),
      [p.species, typeof p.age === 'number' ? `${p.age} years` : null].filter(Boolean).join(' · '),
    ],
  })

const points = (v: unknown, out: LngLatPoint[]) => {
  if (Array.isArray(v) && typeof v[0] === 'number') out.push([v[0] as number, v[1] as number])
  else if (Array.isArray(v)) v.forEach((x) => points(x, out))
}

/** A request to frame the areas: `asked` when a person pressed for it, which always moves the map. */
export interface Fit {
  key: number
  asked: boolean
}

function FitTo({ shapes, fit }: { shapes: GeoJSON.Geometry[]; fit: Fit }) {
  const { map, isLoaded } = useMap()
  const fitted = useRef<number | null>(null)
  useEffect(() => {
    if (!map || !isLoaded || fitted.current === fit.key) return
    if (!fit.asked && keepsView(map, shapes)) {
      fitted.current = fit.key
      return
    }
    const all: LngLatPoint[] = []
    for (const s of shapes) points('coordinates' in s ? s.coordinates : [], all)
    if (fitMapToPoints(map, all, { padding: 48, maxZoom: 16, duration: 0, minSpan: 0.003 })) fitted.current = fit.key
  }, [map, isLoaded, fit, shapes])
  return null
}

/** Hands the page the map's view, for "Use the map view". */
function ViewProbe({
  targetRef,
}: {
  targetRef: MutableRefObject<(() => [number, number, number, number] | null) | null>
}) {
  const { map } = useMap()
  useEffect(() => {
    targetRef.current = () => {
      if (!map) return null
      const b = map.getBounds()
      return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]
    }
  }, [map, targetRef])
  return null
}

export interface HeatMapStatus {
  loading: boolean
  belowMinZoom: boolean
  error: string | null
  truncated: boolean
  stands: number
}

/** VRI volume per hectare over the whole view, stand by stand: a scouting map, never summed. */
function HeatMapLayer({ rules, onStatus }: { rules: VriVolumeRules; onStatus: (s: HeatMapStatus) => void }) {
  const { map } = useMap()
  const view = useViewWindowRead(map, {
    enabled: true,
    minZoom: HEAT_MAP_MIN_ZOOM,
    read: (window, signal) => readVriForView(window.bounds, (url, init) => fetch(url, init), { signal }),
  })
  const data = useMemo(() => (view.data ? vriDensityFeatures(view.data.features, rules) : null), [view.data, rules])
  useEffect(() => {
    onStatus({
      loading: view.loading,
      belowMinZoom: view.belowMinZoom,
      error: view.error,
      truncated: !!view.data?.truncated,
      stands: data?.features.length ?? 0,
    })
  }, [view.loading, view.belowMinZoom, view.error, view.data, data, onStatus])
  if (!data || view.belowMinZoom) return null
  return (
    <MapFillLayer
      data={data}
      sourceKey="timber-volume-heat"
      fillColor={densityFillExpression() as never}
      fillOpacity={0.6}
      lineColor="#14532d"
      lineWidth={0.4}
      lineOpacity={0.35}
      hoverHtml={standTip}
    />
  )
}

/** A brought volume raster, read for the view, in the density classes. */
function ImportedRasterLayer({ state, id }: { state: TimberVolumeState; id: string }) {
  const { map } = useMap()
  const raster = state.rasters.find((r) => r.id === id)
  const source = useMemo(() => (raster ? state.fileSource(raster.name) : null), [raster, state])
  const view = useRasterView(map, { source, files: raster?.files, enabled: !!raster })
  return <RasterViewLayer idPrefix="timber-volume-raster" windows={view.windows} source={source} opacity={0.75} />
}

export function VolumeMap({
  state,
  sketch,
  heatMap,
  onHeatStatus,
  mapShows,
  onMapShows,
  fit,
  viewRef,
  around,
}: {
  state: TimberVolumeState
  sketch: MapSketchController
  heatMap: boolean
  onHeatStatus: (s: HeatMapStatus) => void
  /** `vri` for the area's inventory pieces, else a brought raster's id. */
  mapShows: string
  onMapShows: (value: string) => void
  fit: Fit
  viewRef: MutableRefObject<(() => [number, number, number, number] | null) | null>
  /** The ground to open on while there is no area yet. */
  around?: GeoJSON.Geometry
}) {
  const areas = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: state.areas.map((a) => ({
        type: 'Feature',
        id: a.id,
        geometry: a.shape,
        properties: { id: a.id, name: a.name },
      })),
    }),
    [state.areas],
  )
  const pieces = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: state.vriPieces.map((p) => ({
        type: 'Feature',
        geometry: p.geometry,
        properties: {
          id: p.featureId,
          density: p.result.density,
          status: p.result.status,
          species: p.attributes.speciesCode,
          age: p.attributes.ageYears,
        },
      })),
    }),
    [state.vriPieces],
  )
  // The block it was opened for is shown before its estimate is asked for.
  const shapes = useMemo(
    () => (state.areas.length ? state.areas.map((a) => a.shape) : around ? [around] : []),
    [state.areas, around],
  )
  const [view] = useState(() => openingView({ center: PRINCE_GEORGE, zoom: 13 }, true))
  return (
    <div className="relative h-full min-h-0 w-full" data-testid="timber-volume-map">
      <Map {...view} shared={{}} controls={WORKSPACE_MAP_CONTROLS}>
        {heatMap && <HeatMapLayer rules={state.rules} onStatus={onHeatStatus} />}
        {mapShows === 'vri' ? (
          <MapFillLayer
            data={pieces}
            sourceKey="timber-volume-pieces"
            fillColor={densityFillExpression() as never}
            fillOpacity={0.82}
            lineColor="#14532d"
            lineWidth={0.8}
            lineOpacity={0.6}
            hoverHtml={standTip}
          />
        ) : (
          <ImportedRasterLayer state={state} id={mapShows} />
        )}
        <MapLineLayer
          data={areas}
          sourceKey="timber-volume-areas"
          color={AREA_COLOR}
          width={['case', ['==', ['get', 'id'], state.area?.id ?? ''], 3.5, 2] as never}
          onFeatureClick={(id) => state.setSelected(String(id))}
          hoverHtml={(p) => mapTooltipHtml({ title: String(p.name), lines: ['Click to estimate this area'] })}
        />
        <MapSketch sketch={sketch} color={AREA_COLOR} testId="timber-volume-sketch" />
        <FitTo shapes={shapes} fit={fit} />
        <ViewProbe targetRef={viewRef} />
      </Map>
      {state.rasters.length > 0 && (
        <div className="absolute left-2 top-2 z-10 w-56 rounded-md border bg-background/95 p-1 shadow-sm">
          <StyledSelect value={mapShows} onValueChange={onMapShows} aria-label="The area's map shows">
            <option value="vri">Area: inventory stands (VRI)</option>
            {state.rasters.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </StyledSelect>
        </div>
      )}
      <MapLegendPanel title="m³/ha" collapsible defaultCollapsed="mobile" width="sm">
        <div className="space-y-0.5" data-testid="timber-volume-legend">
          {VOLUME_DENSITY_STYLE.classes
            .filter((c) => c.color)
            .map((c) => (
              <LegendItem key={c.label} color={c.color!} swatchShape="square" label={c.label.replace(' - ', '–')} />
            ))}
          <LegendItem color={VOLUME_UNKNOWN_COLOR} swatchShape="square" label="No volume at the utilization" />
          <LegendItem color={AREA_COLOR} swatchShape="line" label="Area" />
        </div>
      </MapLegendPanel>
    </div>
  )
}
