import { useMemo } from 'react'
import type { Feature, MultiPolygon } from 'geojson'
import pointOnFeature from '@turf/point-on-feature'
import { MapMarker, MarkerContent } from '@/components/ui/map'
import { bins } from '../forest-patches/project'
import { CLASS_INITIALS, CLASS_NAMES } from './colors'

/** Past this many, the numbers would cover the map: the list and the pointer still give them. */
const MOST = 30

/** One number and size on each patch, so its class never rests on colour alone. */
export function PatchNumbers({ patches }: { patches: readonly Feature<MultiPolygon>[] }) {
  const labels = useMemo(
    () =>
      patches.length > MOST
        ? []
        : patches.map(({ geometry, properties: p }) => {
            // The largest piece holds the number, where a boundary has cut the patch into several.
            const largest = geometry.coordinates.reduce((a, b) => (b[0].length > a[0].length ? b : a))
            const at = pointOnFeature({
              type: 'Feature',
              properties: {},
              geometry: { type: 'Polygon', coordinates: largest },
            }).geometry.coordinates
            const band = p?.band ?? bins.indexOf(p?.bin)
            return {
              id: Number(p?.id),
              at,
              name: CLASS_NAMES[band] ?? 'Unclassified',
              initial: CLASS_INITIALS[band] ?? '?',
            }
          }),
    [patches],
  )
  return labels.map(({ id, at, name, initial }) => (
    <MapMarker key={id} longitude={at[0]} latitude={at[1]} className="pointer-events-none">
      <MarkerContent>
        <span className="block -translate-y-3.5 whitespace-nowrap rounded bg-background/90 px-1 text-2xs font-semibold leading-4 text-foreground shadow-sm">
          {id} · <span className="max-md:hidden">{name}</span>
          <span className="md:hidden">{initial}</span>
        </span>
      </MarkerContent>
    </MapMarker>
  ))
}
