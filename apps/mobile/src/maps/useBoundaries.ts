import { evRegions, evOverlay } from './evAreas'
import { waterOverlay, waterRegions } from './waterAreas'
import { useEffect, useMemo, useState } from 'react'
import { areaLevels, regions, type AreaLevel } from '@/lib/mapApps/boundaries'
import type { MapAppId } from '@/lib/mapApps/catalogue'
import { referenceShapes, referencePlaces } from '@/lib/mapApps/referenceAreas'
import type { Place } from '@/lib/mapApps/places'
import { reader } from './source'
import type { WaterView } from './useWater'

type Loaded = { app: MapAppId; level: AreaLevel; areas: Place[]; ev?: ReturnType<typeof evRegions> }
type Selections = Partial<Record<MapAppId, AreaLevel>>
/** Keep the previous outlines in place until their replacement is usable.
 * A map owns its choice, never a copy of every other map's polygons. */
export function useBoundaries(app: MapAppId, online: boolean, results: Place[], waterView: WaterView = 'facilities') {
  const [requested, set] = useState<Selections>({})
  const [last, show] = useState<Loaded>()
  const [issue, report] = useState('')
  const [retry, again] = useState(0)
  const level = online && !areaLevels(app) ? requested[app] : undefined
  const current = level && last?.app === app ? last : undefined
  useEffect(() => {
    report('')
    if (!level) {
      show(undefined)
      return
    }
    if (last?.app === app && last.level === level) return
    const controller = new AbortController()
    void reader(controller.signal)
      .geo(regions[level].file)
      .then((features) => {
        if (controller.signal.aborted) return
        const areas = referencePlaces(features, level)
        if (!areas.length) throw Error('No boundaries available.')
        show({ app, level, areas, ev: app === 'ev' ? evRegions(features, level) : undefined })
      })
      .catch((e) => {
        if (!controller.signal.aborted) report(e instanceof Error ? e.message : 'Boundaries unavailable.')
      })
    return () => controller.abort()
  }, [level, last, app, retry])
  const stations = app === 'air' ? results : undefined
  const chargers = app === 'ev' ? results : undefined
  const ev = useMemo(
    () => (current?.ev && chargers ? evOverlay(current.ev, current.level, chargers) : undefined),
    [current, chargers],
  )
  const outlines = app === 'water' ? current?.areas : undefined
  const systems = useMemo(() => outlines && waterRegions(outlines), [outlines])
  const facilities = app === 'water' ? results : undefined
  const water = useMemo(
    () => (systems && current && facilities ? waterOverlay(systems, current.level, facilities, waterView) : undefined),
    [systems, current, facilities, waterView],
  )
  /** Areas shaded by what this map lists in them, which open their own details. */
  const counted = ev ?? water
  const overlay = useMemo(
    () => counted ?? (current ? referenceShapes(current.areas, stations) : undefined),
    [current, stations, counted],
  )
  return {
    overlay,
    counted,
    ev,
    level,
    displayed: current?.level,
    pending: level !== current?.level && !issue,
    issue,
    retry: () => again((n) => n + 1),
    clear: (id: MapAppId) => set((s) => ({ ...s, [id]: undefined })),
    select: (next?: AreaLevel, id: MapAppId = app) => set((s) => ({ ...s, [id]: next })),
  }
}
