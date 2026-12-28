/** Measure a bump, bank or hollow: click it, read its size, and see what the province has on file nearby. */
import { useCallback, useMemo, useState } from 'react'
import { MapMarker, MarkerContent } from '@/components/ui/map'
import { MapLineLayer } from '@/components/ui/map-layers'
import { LandformCard } from '@/features/relief-lens/landform/LandformCard'
import { LandformRecords } from '@/features/relief-lens/landform/LandformRecords'
import { useLandform } from '@/features/relief-lens/landform/useLandform'

type Place = { lng: number; lat: number }

export function useLandformTool() {
  const [open, setOpen] = useState(false)
  const [point, setPoint] = useState<Place | null>(null)
  const landform = useLandform(open ? point : null)
  return {
    ...{ open, point, landform },
    start: useCallback(() => setOpen(true), []),
    measureAt: useCallback((place: Place) => {
      setPoint(place)
      setOpen(true)
    }, []),
    close: useCallback(() => {
      setOpen(false)
      setPoint(null)
    }, []),
  }
}
export type LandformTool = ReturnType<typeof useLandformTool>

export function LandformPanel({ tool, onFlipLight }: { tool: LandformTool; onFlipLight: () => void }) {
  const { state, reads, covered, retry } = tool.landform
  return (
    <LandformCard
      placeClassName="left-10 top-4 w-[min(22rem,calc(100%-1rem))]"
      className="flex max-h-[min(34rem,calc(100dvh-14rem))] flex-col overflow-y-auto"
      pointKey={tool.point ? `${tool.point.lng},${tool.point.lat}` : undefined}
      state={state}
      source="Mapterhorn"
      onClose={tool.close}
      onRetry={retry}
      onFlipLight={onFlipLight}
      records={tool.point ? <LandformRecords reads={reads} covered={covered} /> : undefined}
    />
  )
}

/** Inside a `<Map>`: the base map and the lens's both take it. */
export function LandformLayers({ tool }: { tool: LandformTool }) {
  const { point, landform } = tool
  const feature =
    landform.state.status === 'ready' && landform.state.result.status === 'feature'
      ? landform.state.result.feature
      : null
  const outline = useMemo(
    (): GeoJSON.FeatureCollection => ({
      type: 'FeatureCollection',
      features: feature
        ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: feature.outline } }]
        : [],
    }),
    [feature],
  )
  if (!tool.open) return null
  return (
    <>
      <MapLineLayer data={outline} color="#facc15" width={3} opacity={1} interactive={false} layerOrder={112} />
      {point && (
        <MapMarker longitude={point.lng} latitude={point.lat}>
          <MarkerContent>
            <div className="size-3 rounded-full border-2 border-white bg-black shadow-md" />
          </MarkerContent>
        </MapMarker>
      )}
    </>
  )
}
