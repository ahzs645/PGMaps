import { useEffect, useMemo, useRef, useState } from 'react'
import type { MapMouseEvent } from 'maplibre-gl'
import type { FeatureCollection } from 'geojson'
import { Button } from '@/components/ui/button'
import { useDismissLayer } from '@/components/ui/dismiss-layer'
import { Map, MapControls, MapMarker, MarkerContent, MapPopup, useMap } from '@/components/ui/map'
import { CarriedWithMap } from '@/components/ui/map-carried'
import { MapPaneLegend, type MapKeyData } from '@/components/ui/map-key'
import { MapImageLayer, MapLineLayer } from '@/components/ui/map-layers'
import { KeyValueRows } from '@/components/ui/map-panels'
import { MapPopupCard } from '@/components/ui/map-popup-card'
import { MapPopupFit } from '@/components/ui/map-popup-fit'
import { basemapStyles, SatelliteImagery } from '@/components/ui/map-satellite-imagery'
import { TERRAIN_LAYERS, type TerrainLayer } from '@/lib/lidar/whiteboxTerrain'
import { gridOnCrs } from '@/lib/mapHtml/crsGrid'
import { colourCells, styleLegend } from '@/lib/rasterSources/style'
import type { RasterStyle } from '@/lib/rasterSources/types'
import { crsProjection } from '@/lib/rasterSources/window'
import { cellCentre, cellIndexAt, type Coordinate } from '@/lib/watershed/surfaceGrid'
import type { Basemap } from '../basemaps'
import { LidarLayersControl, LidarLayersPane, LidarTerrain } from '../LidarMap'
import type { TerrainResult } from './analysis'

type Layer = TerrainResult['layers'][number]
const STREAM = '#0369a1',
  BOUNDARY = '#9d174d'
const IMAGE_ID = 'lidar-whitebox-terrain'
const DIRECTIONS = ['NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'N']

function cellLabel(id: TerrainLayer, value: number) {
  if (!Number.isFinite(value)) return '—'
  if (id === 'd8_pointer') return value === 0 ? 'No outflow' : DIRECTIONS[Math.log2(value)] + ' (' + value + ')'
  if (id === 'd8_flow_accum') return value === 1 ? '1 cell' : value + ' cells'
  if (id === 'strahler_stream_order') return String(value)
  return +value.toPrecision(6) + ' ' + TERRAIN_LAYERS[id][1]
}

function styleOf({
  id,
  histogram: {
    domain: [min, max],
  },
}: Layer): RasterStyle {
  if (id === 'd8_pointer') {
    const colors = ['#ea580c', '#eab308', '#84cc16', '#0d9488', '#0891b2', '#2563eb', '#9333ea', '#e11d48']
    return {
      kind: 'categories',
      categories: [
        { value: 0, label: 'No outflow', color: '#475569' },
        ...DIRECTIONS.map((label, i) => ({ value: 2 ** i, color: colors[i], label })),
      ],
    }
  }
  if (id === 'extract_streams' || id === 'watershed_from_raster_pour_points')
    return {
      kind: 'categories',
      categories: [
        { value: 1, label: TERRAIN_LAYERS[id][0] + ' cells', color: id === 'extract_streams' ? STREAM : '#67e8f9' },
      ],
    }
  if (id === 'slope')
    return { kind: 'ramp', min: 0, max, colors: ['#155e75', '#6ee7b7', '#fef3c7', '#fb923c', '#9f1239'] }
  if (id === 'aspect')
    return { kind: 'ramp', min: 0, max: 360, colors: ['#1e3a8a', '#06b6d4', '#facc15', '#dc2626', '#1e3a8a'] }
  if (id === 'hillshade') return { kind: 'ramp', min, max, colors: ['#0f172a', '#fafaf9'] }
  if (id.includes('curvature')) {
    const half = Math.max(Math.abs(min), Math.abs(max))
    return { kind: 'ramp', min: -half, max: half, colors: ['#9f1239', '#fafaf9', '#075985'] }
  }
  if (id === 'strahler_stream_order' || id === 'd8_flow_accum')
    return { kind: 'ramp', min, max, colors: ['#e0f2fe', '#0ea5e9', '#1e3a8a'] }
  return { kind: 'ramp', min, max, colors: ['#155e75', '#65a30d', '#fde68a', '#b45309', '#f5f5f4'] }
}

function pixels(layer: Layer, style: RasterStyle, width: number, height: number) {
  if (style.kind !== 'ramp')
    return new ImageData(colourCells(layer.values, style, undefined, { size: 256 }), width, height)
  // Scale only the picture. Keep the original cells and mask for the probe, plots and GIS files.
  const scale = (style.max - style.min) / 255
  const indices = layer.values.map((v) => Math.min(255, Math.max(0, (v - style.min) / scale)))
  return new ImageData(colourCells(indices, style, { scale, offset: style.min }, { size: 256 }), width, height)
}

function mapKey(layer: Layer, style: RasterStyle, network: boolean): MapKeyData {
  const [title, unit] = TERRAIN_LAYERS[layer.id]
  const items: MapKeyData['items'] = style.kind === 'ramp' ? [] : styleLegend(style)
  if (network)
    items.push(
      { label: 'Modelled streams', color: STREAM, shape: 'line' },
      { label: 'Basin boundary', color: BOUNDARY, shape: 'line' },
    )
  return {
    title,
    items,
    scale:
      style.kind === 'ramp'
        ? {
            label: title,
            colors: style.colors,
            minLabel: +style.min.toPrecision(3) + ' ' + unit,
            maxLabel: +style.max.toPrecision(3) + ' ' + unit,
            description: title + ' in ' + unit,
          }
        : undefined,
  }
}

type Display = {
  result: TerrainResult
  selected: TerrainLayer
  showNetwork: boolean
  onOutlet: (xy: Coordinate) => void
}

function TerrainLayers({ result, selected, showNetwork, onOutlet }: Display) {
  const { map, isLoaded } = useMap()
  const [cell, setCell] = useState(-1)
  const panel = useRef<HTMLDivElement>(null)
  useDismissLayer({ open: cell >= 0, layer: panel, outside: false, onDismiss: () => setCell(-1) })
  const { info, layers, drainage } = result
  const { width, height, west, north, epsg, cellM, corners } = info
  const fitted = useRef<typeof info | null>(null)
  const layer = layers.find(({ id }) => id === selected) ?? layers[0]
  const [name, unit] = TERRAIN_LAYERS[layer.id]
  const style = useMemo(() => styleOf(layer), [layer])
  const picture = useMemo(() => pixels(layer, style, width, height), [layer, style, width, height])
  const network = !!drainage && showNetwork
  const outline = useMemo<FeatureCollection>(
    () => ({ type: 'FeatureCollection', features: drainage ? [drainage.basin] : [] }),
    [drainage],
  )
  useEffect(() => {
    if (!map || !isLoaded) return
    if (fitted.current !== info) {
      fitted.current = info
      const xs = corners.map((c) => c[0]),
        ys = corners.map((c) => c[1])
      map.fitBounds([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], {
        padding: 48,
        duration: 0,
        maxZoom: 18,
      })
    }
    const pick = ({ lngLat }: MapMouseEvent) =>
      setCell(cellIndexAt(info, ...crsProjection(epsg).forward([lngLat.lng, lngLat.lat] as Coordinate)))
    map.on('click', pick)
    return () => {
      map.off('click', pick)
    }
  }, [map, isLoaded, corners, info, epsg])
  const xy = cellCentre(info, Math.max(0, cell))
  const [lon, lat] = crsProjection(epsg).inverse(xy)
  const supported = Number.isFinite(layers[0].values[cell])
  return (
    <>
      <MapImageLayer
        id={IMAGE_ID}
        image={picture}
        coordinates={corners}
        resampling="nearest"
        opacity={0.91}
        layerOrder={1}
      />
      <CarriedWithMap
        give={() => ({
          grids: [
            {
              ...gridOnCrs(epsg, [west, north - height * cellM, west + width * cellM, north], width, height),
              id: layer.id,
              label: name,
              unit,
              layers: [IMAGE_ID],
              opacity: 0.91,
              style,
              read: () => layer,
            },
          ],
        })}
      />
      {network && (
        <>
          <MapLineLayer
            sourceKey="whitebox-streams"
            layerOrder={2}
            data={drainage.streams}
            color="#ffffff"
            width={4}
            opacity={0.9}
            interactive={false}
          />
          <MapLineLayer
            sourceKey="whitebox-streams"
            layerOrder={3}
            data={drainage.streams}
            color={STREAM}
            width={2}
            opacity={1}
            interactive={false}
          />
          <MapLineLayer
            sourceKey="whitebox-basin"
            layerOrder={4}
            data={outline}
            sourceTolerance={0}
            color={BOUNDARY}
            width={2.5}
            opacity={1}
            interactive={false}
          />
          <MapMarker
            className="pointer-events-none"
            longitude={drainage.summary.outlet[0]}
            latitude={drainage.summary.outlet[1]}
          >
            <MarkerContent>
              <span
                title="Outlet"
                className="block size-3.5 rounded-full border-2 border-white bg-rose-700 ring-1 ring-black"
              />
            </MarkerContent>
          </MapMarker>
        </>
      )}
      <MapPaneLegend legend={mapKey(layer, style, network)} />
      {cell >= 0 && (
        <MapPopup longitude={lon} latitude={lat} closeOnClick={false} focusAfterOpen={false} className="w-64">
          <MapPopupFit>
            <div ref={panel}>
              <MapPopupCard
                title={supported ? 'Terrain cell' : 'No ground data'}
                subtitle={xy.map((v) => +v.toFixed(3)).join(', ') + ' · EPSG ' + epsg}
                onClose={() => setCell(-1)}
                closeLabel="Clear selection"
              >
                {supported && (
                  <>
                    <KeyValueRows
                      rows={layers
                        .filter(({ id }) =>
                          [selected, 'dem', 'slope', 'd8_flow_accum', 'strahler_stream_order'].includes(id),
                        )
                        .map(({ id, values }) => ({
                          label: TERRAIN_LAYERS[id][0],
                          value: cellLabel(id, values[cell]),
                        }))}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        onOutlet(xy)
                        setCell(-1)
                      }}
                    >
                      Use as outlet
                    </Button>
                  </>
                )}
              </MapPopupCard>
            </div>
          </MapPopupFit>
        </MapPopup>
      )}
    </>
  )
}

export function TerrainMap({
  basemap,
  result,
  ...rest
}: Omit<Display, 'result'> & { basemap: Basemap; result: TerrainResult | null }) {
  return (
    <Map
      className="absolute inset-0"
      styles={basemapStyles(basemap)}
      center={[-122.8, 53.9]}
      zoom={6}
      controls={
        <MapControls position="top-right" showZoom showCompass>
          <LidarLayersControl />
        </MapControls>
      }
    >
      <SatelliteImagery visible={basemap === 'satellite'} />
      <LidarTerrain />
      <LidarLayersPane />
      {result && <TerrainLayers {...rest} result={result} />}
    </Map>
  )
}
