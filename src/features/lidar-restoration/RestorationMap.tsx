import { useEffect, useMemo, useState } from 'react'
import type { MapMouseEvent } from 'maplibre-gl'
import proj4 from 'proj4'
import { Map, MapControls, MapScaleBar, useMap } from '@/components/ui/map'
import { MapImageLayer, type MapQuadCoordinates } from '@/components/ui/map-layers'
import { LegendItem, MapGradientLegendItem, MapLegendPanel, MapOverlay } from '@/components/ui/map-panels'
import { GROUND_CLASSES, GROUND_COLORS } from '@/lib/lidar/groundClasses'
import { hexRgb } from '@/lib/rasterSources/style'
import {
  IMAGERY_BASEMAPS,
  MapBasemapControl,
  SatelliteImagery,
  useStoredImageryBasemap,
  type ImageryBasemap,
} from '@/components/ui/map-satellite-imagery'
import { PG_CENTER } from '@/components/ui/map-styles'
import { indexAt, type AnalysisResult } from './model'
import { ALL_PRODUCTS as PRODUCTS, analysisRaster, type AnalysisProduct as Product } from './products'
import { projectionDefinition, rasterCorners, rasterStats } from './outputs'

/** The preview ramp, low to high; the legend draws the same two stops. */
const RAMP_LOW = [240, 248, 210] as const
const RAMP_HIGH = [20, 138, 50] as const
const RAMP_COLORS = [RAMP_LOW, RAMP_HIGH].map(([r, g, b]) => `rgb(${r}, ${g}, ${b})`)
const GROUND_RGB = GROUND_COLORS.map(hexRgb)

function RasterLayer({
  result,
  product,
  basemap,
}: {
  result: AnalysisResult
  product: Product
  basemap: ImageryBasemap
}) {
  const { map, isLoaded } = useMap()
  const [picked, setPicked] = useState<{ product: Product; text: string } | null>(null)
  const g = analysisRaster(result, product)
  const preview = useMemo(() => {
    const stats = product === 'confidence' ? null : rasterStats(g)
    const min = stats?.min ?? 0,
      max = stats?.max ?? 1
    const canvas = document.createElement('canvas')
    // MapLibre 5 requests mipmaps for square power-of-two image textures when
    // nearest resampling is selected, but ImageSource creates no mipmaps. One
    // transparent east column avoids that black-texture path without changing data.
    // Bound the preview texture even for a long strip of streamed tiles.
    // Cell inspection and exports always read the original grid.
    const scale = Math.min(1, 2048 / Math.max(g.width, g.height))
    const width = Math.ceil(g.width * scale),
      height = Math.ceil(g.height * scale)
    const pad = width === height && (width & (width - 1)) === 0 ? 1 : 0
    canvas.width = width + pad
    canvas.height = height
    const context = canvas.getContext('2d')!
    const pixels = context.createImageData(canvas.width, height)
    for (let row = 0; row < height; row++) {
      const start = Math.floor(((row + 0.5) * g.height) / height) * g.width
      for (let col = 0; col < width; col++) {
        const v = g.values[start + Math.floor(((col + 0.5) * g.width) / width)]
        if (!Number.isFinite(v)) continue
        const pixel = 4 * (row * canvas.width + col)
        if (product === 'confidence') pixels.data.set(GROUND_RGB[v - 1], pixel)
        else {
          const t = Math.max(0, Math.min(1, (v - min) / (max - min || 1)))
          for (let band = 0; band < 3; band++)
            pixels.data[pixel + band] = Math.round(RAMP_LOW[band] + (RAMP_HIGH[band] - RAMP_LOW[band]) * t)
        }
        pixels.data[pixel + 3] = 230
      }
    }
    context.putImageData(pixels, 0, 0)
    return { url: canvas.toDataURL(), stats, width: g.width * (canvas.width / width) }
  }, [g, product])
  const coordinates = rasterCorners({ ...g, width: preview.width }, result.epsg) as MapQuadCoordinates
  useEffect(() => {
    if (!map || !isLoaded) return
    const corners = rasterCorners(result.rasters.terrain, result.epsg)
    map.fitBounds(
      [
        [Math.min(...corners.map((c) => c[0])), Math.min(...corners.map((c) => c[1]))],
        [Math.max(...corners.map((c) => c[0])), Math.max(...corners.map((c) => c[1]))],
      ],
      { padding: 35, duration: 0 },
    )
  }, [map, isLoaded, result])
  useEffect(() => {
    if (!map) return
    const projection = proj4('EPSG:4326', projectionDefinition(result.epsg))
    const click = (event: MapMouseEvent) => {
      const coordinate: [number, number] = [event.lngLat.lng, event.lngLat.lat]
      const [x, y] = projection.forward(coordinate)
      const i = indexAt(g, x, y),
        value = g.values[i]
      const reading =
        product === 'confidence'
          ? GROUND_CLASSES[value - 1] + ' ground'
          : value?.toFixed(3) + ' ' + PRODUCTS[product].unit
      setPicked({
        product,
        text:
          i < 0 || !Number.isFinite(value)
            ? 'NoData at this location'
            : `${reading} · cell ${(i % g.width) + 1}, ${Math.floor(i / g.width) + 1}`,
      })
    }
    map.on('click', click)
    return () => {
      map.off('click', click)
    }
  }, [map, g, product, result.epsg])
  const unit = PRODUCTS[product].unit
  return (
    <>
      {/* Re-added on top after a basemap switch: imagery goes in under the basemap's labels, or on top of
          everything when the style has none, and must never cover the results. */}
      <MapImageLayer
        key={basemap}
        id="restoration-raster"
        url={preview.url}
        coordinates={coordinates}
        opacity={0.9}
        resampling="nearest"
      />
      <MapLegendPanel
        title={PRODUCTS[product].label}
        description={`${g.cellM} m cells`}
        collapsible
        defaultCollapsed="mobile"
        aria-label="Raster legend"
      >
        {preview.stats ? (
          <MapGradientLegendItem
            colors={RAMP_COLORS}
            minLabel={preview.stats.min === null ? 'NoData' : `${preview.stats.min.toFixed(2)} ${unit}`}
            maxLabel={preview.stats.max === null ? 'NoData' : `${preview.stats.max.toFixed(2)} ${unit}`}
          />
        ) : (
          GROUND_CLASSES.map((name, i) => (
            <LegendItem key={name} label={name} color={GROUND_COLORS[i]} swatchShape="square" />
          ))
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          {product === 'confidence' ? 'Includes grid margins. ' : 'Transparent = NoData. '}Click for a source cell
          value.
        </p>
        <p role="status" className="mt-1 text-xs">
          {picked?.product === product ? picked.text : ''}
        </p>
      </MapLegendPanel>
    </>
  )
}

export function RestorationMap({ result, product }: { result: AnalysisResult | null; product: Product }) {
  const [basemap, setBasemap] = useStoredImageryBasemap('pgmaps-restoration-basemap')
  return (
    <Map
      center={PG_CENTER}
      zoom={10}
      controls={
        <MapControls position="top-right" showZoom showCompass showFullscreen>
          <MapBasemapControl choices={IMAGERY_BASEMAPS} value={basemap} onChange={setBasemap} />
        </MapControls>
      }
    >
      <SatelliteImagery visible={basemap === 'satellite'} />
      <MapScaleBar />
      {result && <RasterLayer result={result} product={product} basemap={basemap} />}
      {!result && (
        <MapOverlay position="top-left" clearChrome className="max-w-sm p-4 text-sm">
          Choose local LiDAR files and run the analysis to display restoration metrics here.
        </MapOverlay>
      )}
    </Map>
  )
}
