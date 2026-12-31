import type { Map as MapInstance } from 'maplibre-gl'
import { useEffect, useState } from 'react'
import type { LngLat } from '@/lib/tripOptions/model'

/** Milliseconds between two looks at a moving map. */
const EVERY = 250

/** The south-west and north-east corners of what the map shows, followed a few times a second while it moves. */
export function useMapCorners(map: MapInstance | null): [LngLat, LngLat] | null {
  const [corners, setCorners] = useState<[LngLat, LngLat] | null>(null)
  useEffect(() => {
    if (!map) return
    const read = () => {
      const bounds = map.getBounds()
      setCorners([bounds.getSouthWest().toArray(), bounds.getNorthEast().toArray()])
    }
    let waiting: number | undefined
    const follow = () => {
      waiting ??= window.setTimeout(() => {
        waiting = undefined
        read()
      }, EVERY)
    }
    read()
    map.on('move', follow)
    return () => {
      window.clearTimeout(waiting)
      map.off('move', follow)
    }
  }, [map])
  return corners
}
