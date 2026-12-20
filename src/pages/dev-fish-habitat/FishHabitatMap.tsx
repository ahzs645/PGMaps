import { useEffect, useMemo } from 'react'
import { Map, MapMarker, MarkerContent, useMap, WORKSPACE_MAP_CONTROLS } from '@/components/ui/map'
import { MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { LegendItem, MapLegendPanel, MapMarkerDot, MapSwatch } from '@/components/ui/map-panels'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import type { Subbasin } from '@/lib/watershed/subbasins'
import type { HabitatSegment, HabitatSpecies } from '@/lib/watershed/upstreamHabitat'
import type { Coordinate } from '@/lib/watershed/surfaceGrid'
import { HABITAT_COLOURS, HABITAT_COLOUR_EXPRESSION, HABITAT_LEGEND, habitatFeatures } from './habitatLayers'

const POINT_COLOUR = '#c026d3'
const SUBBASIN_COLOURS = ['#f59e0b', '#8b5cf6', '#10b981', '#ef4444', '#3b82f6', '#ec4899', '#84cc16', '#06b6d4']

/** A click on the map picks the point to read upstream of. */
function ClickToRead({ onSelect }: { onSelect: (point: Coordinate) => void }) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded) return
    const handle = (event: { lngLat: { lng: number; lat: number } }) => onSelect([event.lngLat.lng, event.lngLat.lat])
    map.on('click', handle)
    return () => {
      map.off('click', handle)
    }
  }, [map, isLoaded, onSelect])
  return null
}

/**
 * Frames the watershed and the point once, when a new watershed arrives: fwapg may return the watershed
 * of the whole FWA segment above the point rather than one cut at it, which leaves the point outside.
 */
function FitTo({
  outline,
  point,
}: {
  outline: GeoJSON.Polygon | GeoJSON.MultiPolygon | null
  point: Coordinate | null
}) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded || !outline) return
    const rings = [
      ...(outline.type === 'Polygon' ? outline.coordinates : outline.coordinates.flat()),
      point ? [point] : [],
    ]
    let w = Infinity,
      s = Infinity,
      e = -Infinity,
      n = -Infinity
    for (const ring of rings)
      for (const [x, y] of ring) {
        w = Math.min(w, x)
        e = Math.max(e, x)
        s = Math.min(s, y)
        n = Math.max(n, y)
      }
    if (Number.isFinite(w)) map.fitBounds([w, s, e, n], { padding: 48, maxZoom: 14, duration: 600 })
    // The point follows the watershed: a new one comes with every new point.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, isLoaded, outline])
  return null
}

const pieceHover = (p: Record<string, unknown>) =>
  mapTooltipHtml({
    title: String(p.habitat ?? ''),
    subtitle: `${p.lengthM} m${p.gradientPercent != null ? ` · ${p.gradientPercent} %` : ''}`,
    footer: p.channelWidthM != null ? `Modelled channel width ${p.channelWidthM} m` : undefined,
  })

export function FishHabitatMap({
  camera,
  point,
  pieces,
  species,
  watershed,
  subbasins,
  breakPoints,
  onPoint,
}: {
  camera: { center: Coordinate; zoom: number }
  point: Coordinate | null
  pieces: readonly HabitatSegment[]
  species: HabitatSpecies
  watershed: GeoJSON.Polygon | GeoJSON.MultiPolygon | null
  subbasins: readonly Subbasin<{ name: string }>[]
  breakPoints: readonly Coordinate[]
  onPoint: (point: Coordinate) => void
}) {
  const network = useMemo(() => habitatFeatures(pieces, species), [pieces, species])
  const shed = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: watershed ? [{ type: 'Feature', geometry: watershed, properties: { id: 'watershed' } }] : [],
    }),
    [watershed],
  )
  const basins = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: subbasins.flatMap((s, i) =>
        s.outline
          ? [
              {
                type: 'Feature' as const,
                geometry: s.outline,
                properties: { id: i, name: s.point.name, colour: SUBBASIN_COLOURS[i % SUBBASIN_COLOURS.length] },
              },
            ]
          : [],
      ),
    }),
    [subbasins],
  )
  return (
    <Map center={camera.center} zoom={camera.zoom} controls={WORKSPACE_MAP_CONTROLS}>
      <ClickToRead onSelect={onPoint} />
      <FitTo outline={watershed} point={point} />
      <MapFillLayer
        data={shed}
        interactive={false}
        fillColor="#c026d3"
        fillOpacity={subbasins.length ? 0 : 0.08}
        lineColor="#86198f"
        lineWidth={1.6}
        lineOpacity={0.8}
        layerOrder={1}
      />
      <MapFillLayer
        data={basins}
        interactive
        fillColor={['get', 'colour']}
        fillOpacity={0.22}
        lineColor="#1f2937"
        lineWidth={1.2}
        layerOrder={2}
        hoverHtml={(p) => mapTooltipHtml({ title: String(p.name ?? 'Sub-basin') })}
      />
      <MapLineLayer
        data={network}
        color={HABITAT_COLOUR_EXPRESSION}
        width={['interpolate', ['linear'], ['zoom'], 8, 1.4, 13, 3.2]}
        opacity={0.95}
        layerOrder={3}
        hoverHtml={pieceHover}
      />
      {breakPoints.map(([lng, lat], i) => (
        <MapMarker key={`${lng},${lat},${i}`} longitude={lng} latitude={lat}>
          <MarkerContent>
            <MapMarkerDot color="#1f2937" className="size-3" />
          </MarkerContent>
        </MapMarker>
      ))}
      {point && (
        <MapMarker longitude={point[0]} latitude={point[1]}>
          <MarkerContent>
            <MapMarkerDot color={POINT_COLOUR} className="size-4 ring-4 ring-fuchsia-300/50" />
          </MarkerContent>
        </MapMarker>
      )}
      {pieces.length > 0 && (
        <MapLegendPanel title="Upstream habitat" collapsible defaultCollapsed="mobile" width="fit">
          {HABITAT_LEGEND.map((item) => (
            <LegendItem
              key={item.key}
              color={HABITAT_COLOURS[item.key]}
              label={item.label}
              swatch={<MapSwatch color={HABITAT_COLOURS[item.key]} />}
            />
          ))}
        </MapLegendPanel>
      )}
    </Map>
  )
}
