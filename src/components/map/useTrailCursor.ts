import { useEffect, useEffectEvent, useMemo, useState, useSyncExternalStore } from 'react'
import { readTrailTrace, type TrailTiles } from '@/lib/mapApps/trailTiles'
import { tracePoint, type TrailTrace } from '@/lib/mapApps/trailTerrain'
import type { MapPick } from '@/lib/mapApps/miniMapSelection'

export type LocatedTrail = MapPick & { longitude: number; latitude: number }
export type ProfilePoint = { fraction: number; distance: string; elevation: string | null }
export type Scrub = (reading: ProfilePoint | null) => Promise<void>

// Only the markers subscribe. Dragging across a chart must not rerender
// the sheet, send its props back across Expo's bridge, or restyle the map.
export function createTrailCursor(reversed: boolean) {
  let reading: ProfilePoint | null = null
  const listeners = new Set<() => void>()
  return {
    reversed,
    async move(next: ProfilePoint | null) {
      if (reading?.fraction === next?.fraction) return
      reading = next
      for (const notify of listeners) notify()
    },
    read: () => reading,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
export type TrailCursor = ReturnType<typeof createTrailCursor>
type Bounds = [number, number, number, number]
export function useTrailCursor(
  row: LocatedTrail | undefined,
  reversed: boolean,
  open: () => TrailTiles | Promise<TrailTiles>,
  frame: (bounds: Bounds) => void,
) {
  const id = row?.id,
    layer = row?.layer,
    length = row?.lengthM || row?.trail?.distance
  const lon = row?.longitude,
    lat = row?.latitude
  const profile = !!row?.trail?.profile
  const key = useMemo(
    () => ({ id, layer, length, lon, lat, profile, open }),
    [id, layer, length, lon, lat, profile, open],
  )
  const controller = useMemo(() => ({ ...createTrailCursor(reversed), key }), [key, reversed])
  const [loaded, setLoaded] = useState<{ key: typeof key; trace: TrailTrace }>()
  const onReady = useEffectEvent(frame)
  useEffect(() => {
    const { id, layer, length, lon, lat, profile, open } = key
    if (!profile || !id || !layer || !length || lon == null || lat == null) return
    const abort = new AbortController()
    async function load(target: { id: number; layer: string; length: number }, position: [number, number]) {
      const tiles = await open()
      const trace = await readTrailTrace(tiles, target, position, abort.signal)
      if (!trace || abort.signal.aborted) return
      setLoaded({ key, trace })
      const bounds: Bounds = [180, 90, -180, -90]
      for (const [x, y] of trace.path) {
        bounds[0] = Math.min(bounds[0], x)
        bounds[1] = Math.min(bounds[1], y)
        bounds[2] = Math.max(bounds[2], x)
        bounds[3] = Math.max(bounds[3], y)
      }
      onReady(bounds)
    }
    // A sheet remains usable when the archive only has clipped segments.
    void load({ id, layer, length }, [lon, lat]).catch(() => {})
    return () => abort.abort()
  }, [key])
  return { controller, trace: loaded?.key === controller.key ? loaded.trace : undefined }
}
export function useTrailMarkers(trace: TrailTrace, controller: TrailCursor) {
  const { reversed } = controller
  const reading = useSyncExternalStore(controller.subscribe, controller.read, controller.read)
  const start = tracePoint(trace, reversed ? 1 : 0)
  const finish = tracePoint(trace, reversed ? 0 : 1)
  const point = reading && tracePoint(trace, reversed ? 1 - reading.fraction : reading.fraction)
  return { start, finish, point, reading }
}
