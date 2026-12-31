import { useEffect, useMemo, useState } from 'react'
import type * as maplibregl from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { MapImageLayer, MapLineLayer } from '@/components/ui/map-layers'
import { MapMarker, MarkerContent } from '@/components/ui/map-markers'
import type { ShownAirphoto } from '@/components/airphotos/AirphotoYears'
import { readPlacedCog } from '@/components/airphotos/placedCog'
import { imageCornersLngLat, ringLngLat } from '@/lib/airphotos/footprint'
import { CENTROIDS_CREDIT, STAC_CREDIT } from '@/lib/airphotos/reads'
import type { YearChoice } from '@/lib/airphotos/selection'

/** Picks a point on a map click. */
export function PickPoint({ onPick }: { onPick: (point: [number, number]) => void }) {
  const { map } = useMap()
  useEffect(() => {
    if (!map) return
    const click = (event: maplibregl.MapMouseEvent) => onPick([event.lngLat.lng, event.lngLat.lat])
    map.on('click', click)
    map.getCanvas().style.cursor = 'crosshair'
    return () => {
      map.off('click', click)
      if (map.getCanvas()) map.getCanvas().style.cursor = ''
    }
  }, [map, onPick])
  return null
}

/** The fly-placed thumbnail's pixels, read once per item; null while reading or when the read fails. */
function usePlacedPixels(url: string | null) {
  const [held, setHeld] = useState<{ url: string; image: ImageData | null; error: string | null } | null>(null)
  useEffect(() => {
    if (!url) return
    const abort = new AbortController()
    readPlacedCog(url, abort.signal).then(
      (image) => !abort.signal.aborted && setHeld({ url, image, error: null }),
      (e: unknown) =>
        !abort.signal.aborted && setHeld({ url, image: null, error: e instanceof Error ? e.message : String(e) }),
    )
    return () => abort.abort()
  }, [url])
  return held && held.url === url ? held : null
}

/**
 * The point, the footprints of the open year's frames, and the shown frame on the map: fly's placed
 * thumbnail where stac-airphoto-bc has it, otherwise the province's thumbnail on its estimated
 * footprint at the chosen rotation.
 */
export function AirphotoMapLayers({
  point,
  years,
  shown,
  opacity,
}: {
  point: [number, number] | null
  years: readonly YearChoice[]
  shown: ShownAirphoto | null
  opacity: number
}) {
  const footprintData = useMemo<GeoJSON.FeatureCollection>(() => {
    const year = shown ? years.find((y) => y.year === shown.hit.frame.year) : undefined
    const hits = year ? year.frames : years.map((y) => y.best)
    return {
      type: 'FeatureCollection',
      features: hits.map((h) => {
        const ring = ringLngLat(h.footprint)
        return {
          type: 'Feature',
          properties: { tag: h.frame.tag, year: h.frame.year, shown: shown?.hit.frame.id === h.frame.id ? 1 : 0 },
          geometry: { type: 'LineString', coordinates: [...ring, ring[0]] },
        }
      }),
    }
  }, [years, shown])
  const placed = usePlacedPixels(shown?.placed?.cogUrl ?? null)
  const corners = shown ? imageCornersLngLat(shown.hit.footprint, shown.rotation) : null
  return (
    <>
      <MapLineLayer
        sourceKey="airphoto-footprints"
        layerOrder={20}
        data={footprintData}
        color={['case', ['==', ['get', 'shown'], 1], '#dc2626', '#f59e0b'] as never}
        width={['case', ['==', ['get', 'shown'], 1], 2.5, 1.2] as never}
        interactive={false}
      />
      {shown?.placed && placed?.image ? (
        <MapImageLayer
          id="airphoto-drape"
          layerOrder={10}
          image={placed.image}
          coordinates={shown.placed.corners}
          opacity={opacity}
          attribution={STAC_CREDIT}
        />
      ) : shown && corners && shown.hit.frame.thumbnailUrl && !shown.placed ? (
        <MapImageLayer
          id="airphoto-drape"
          layerOrder={10}
          url={shown.hit.frame.thumbnailUrl}
          coordinates={corners}
          opacity={opacity}
          attribution={CENTROIDS_CREDIT}
        />
      ) : null}
      {point && (
        <MapMarker longitude={point[0]} latitude={point[1]}>
          <MarkerContent>
            <span
              className="block h-4 w-4 rounded-full border-2 border-white bg-red-600 shadow"
              data-testid="airphoto-point"
              aria-label="Chosen point"
            />
          </MarkerContent>
        </MapMarker>
      )}
    </>
  )
}
