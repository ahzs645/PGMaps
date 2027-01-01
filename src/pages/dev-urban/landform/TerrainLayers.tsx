import { useMemo } from 'react'
import type { TerrainDisplay, TerrainProfile } from '@pgmaps/geo-toolkit/grids'
import { MapCircleLayer, MapImageLayer, MapLineLayer } from '@/components/ui/map-layers'
import type { TerrainLayer } from './analysis'
import { PROFILE_COLOR } from './ProfilePanel'

export function TerrainLayers({
  display,
  mode,
  opacity,
  contours,
  profile,
  cursor,
}: {
  display: TerrainDisplay
  mode: TerrainLayer
  opacity: number
  contours: boolean
  profile: TerrainProfile | null
  cursor: number
}) {
  const line = useMemo<GeoJSON.FeatureCollection<GeoJSON.LineString> | null>(
    () =>
      profile && profile.points.length > 1
        ? {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates: profile.points.map((p) => p.coordinate) },
              },
            ],
          }
        : null,
    [profile],
  )
  const marker = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point> | null>(
    () =>
      profile?.points[cursor]
        ? {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: {},
                geometry: { type: 'Point', coordinates: profile.points[cursor].coordinate },
              },
            ],
          }
        : null,
    [profile, cursor],
  )
  const imageProps = { coordinates: display.coordinates, resampling: 'nearest' as const }
  return (
    <>
      <MapImageLayer
        {...imageProps}
        layerOrder={1}
        url={typeof mode === 'string' ? display[mode] : mode.url}
        opacity={opacity}
      />
      {mode === 'elevation' && (
        <MapImageLayer {...imageProps} layerOrder={2} url={display.hillshade} opacity={opacity * 0.22} />
      )}
      {display.water && <MapImageLayer {...imageProps} layerOrder={3} url={display.water} opacity={opacity} />}
      {contours && (
        <MapLineLayer
          data={display.contours}
          color="#293534"
          width={['case', ['==', ['get', 'index'], true], 1.4, 0.65]}
          opacity={opacity * 0.74}
          interactive={false}
          layerOrder={4}
        />
      )}
      {line && (
        <>
          <MapLineLayer data={line} color="#ffffff" opacity={1} width={5} interactive={false} layerOrder={5} />
          <MapLineLayer data={line} color={PROFILE_COLOR} opacity={1} width={2.5} interactive={false} layerOrder={6} />
        </>
      )}
      {marker && (
        <MapCircleLayer
          data={marker}
          color={PROFILE_COLOR}
          strokeWidth={2}
          radius={5}
          hoverEnabled={false}
          layerOrder={7}
        />
      )}
    </>
  )
}
