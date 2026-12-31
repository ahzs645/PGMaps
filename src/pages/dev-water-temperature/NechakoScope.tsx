import { useEffect, useMemo, useState } from 'react'
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import { MapLineLayer } from '@/components/ui/map-layers'
import { fetchJson } from '@/lib/fetchJson'

const BOUNDARIES = '/data/boundaries/BCFWA/named_watersheds_stream_order_8_50m.geojson.gz'
type NechakoBoundary = Feature<Polygon | MultiPolygon>
type BoundaryState = { boundary: NechakoBoundary | null; error: boolean }

export function useNechakoBoundary() {
  const [state, setState] = useState<BoundaryState>({ boundary: null, error: false })
  useEffect(() => {
    const controller = new AbortController()
    void fetchJson<FeatureCollection>(BOUNDARIES, controller.signal)
      .then((collection) => {
        const feature = collection.features.find(
          (item): item is NechakoBoundary =>
            String(item.properties?.boundaryCode) === '8886' &&
            (item.geometry?.type === 'Polygon' || item.geometry?.type === 'MultiPolygon'),
        )
        if (!feature) throw new Error('Nechako boundary missing')
        if (!controller.signal.aborted) setState({ boundary: feature, error: false })
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ boundary: null, error: true })
      })
    return () => controller.abort()
  }, [])
  return state
}

export const NECHAKO_COLOR = '#168888'
const DASH = [3, 2]

export function NechakoOutline({ boundary }: { boundary: NechakoBoundary | null }) {
  const data = useMemo<FeatureCollection>(
    () => ({ type: 'FeatureCollection', features: boundary ? [boundary] : [] }),
    [boundary],
  )
  return boundary ? (
    <MapLineLayer data={data} color={NECHAKO_COLOR} width={1.6} dashArray={DASH} interactive={false} />
  ) : null
}
