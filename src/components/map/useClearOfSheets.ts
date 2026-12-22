import { useEffect, useRef } from 'react'
import { useMap } from '@/components/ui/map'
import { useIsMobile } from '@/hooks/useIsMobile'
import { MOTION_DURATION, useReducedMotion } from '@pgmaps/geo-toolkit/ui/motion'
import { useWorkspace, useWorkspaceInteractions } from '@pgmaps/geo-toolkit/workspace/workspace-context'
import { isClear, NO_PADDING, paddingForSheets, shiftedPoint, type Padding } from './sheetPadding'
import { watchVisibleMapArea } from './visibleMapArea'

/**
 * On a phone, keeps the middle of the map in the part no sheet covers: a sheet that opens slides the
 * ground (and a `MapLens` on it) up, and closing it slides them back. It is the map's own camera
 * padding, so the centre, links to the view and flights to a place all mean the middle of what shows.
 * `target` is what the open tool is about; it is brought into view if the sheet would hide it.
 *
 * It never takes the map from a finger or a flight: it waits for them to end. A sheet pulled right
 * up leaves the map as it was. Render inside `<Map>`.
 */
export function useClearOfSheets(target?: { lng: number; lat: number } | null): void {
  const { map, isLoaded } = useMap()
  const workspace = useWorkspace()
  const interactions = useWorkspaceInteractions()
  const isMobile = useIsMobile()
  const duration = useReducedMotion() ? 0 : MOTION_DURATION.camera
  const root = workspace?.root
  const toolbar = workspace?.toolbar
  const lng = target?.lng
  const lat = target?.lat
  const wanted = useRef<{ lng: number; lat: number } | null>(null)
  const refresh = useRef<(() => void) | null>(null)

  const padded = useRef(false)

  useEffect(() => {
    if (!map || !isLoaded) return
    if (!isMobile) {
      // A phone turned on its side can be wide enough for the desktop layout.
      if (padded.current) map.jumpTo({ padding: NO_PADDING })
      padded.current = false
      return
    }
    let frame = 0
    let first = true
    /** Someone else's move to wait for. */
    let waiting = false
    /** The padding our own move is on its way to. */
    let going: Padding | null = null

    const settle = () => {
      frame = 0
      if (map.isMoving() && !going) {
        waiting = true
        return
      }
      const box = map.getContainer().getBoundingClientRect()
      const insets = area.insets()
      const bar = toolbar?.getBoundingClientRect()
      const top = bar?.height ? Math.max(insets.top, bar.bottom - box.top) : insets.top
      const now: Padding = { ...NO_PADDING, ...map.getPadding() }
      const next = paddingForSheets(going ?? now, { ...insets, top }, box)
      if (going && next === going) return
      const point = wanted.current
      const lands = point && shiftedPoint(map.project([point.lng, point.lat]), now, next)
      const centre = point && lands && !isClear(lands, next, box) ? point : null
      if (next === now && !centre) return
      map.easeTo({
        padding: next,
        ...(centre ? { center: [centre.lng, centre.lat] } : {}),
        duration: first ? 0 : duration,
      })
      padded.current = true
      going = map.isMoving() ? next : null
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(settle)
    }
    const rested = () => {
      first = false
      if (!waiting && !going) return
      waiting = false
      // A finger can stop our move part way, so look again.
      going = null
      schedule()
    }
    const moved = (event: { originalEvent?: Event }) => {
      if (event.originalEvent) wanted.current = null
    }
    const area = watchVisibleMapArea(map, root, interactions, schedule)
    map.on('movestart', moved)
    map.on('moveend', rested)
    refresh.current = schedule
    schedule()
    return () => {
      refresh.current = null
      cancelAnimationFrame(frame)
      area.stop()
      map.off('movestart', moved)
      map.off('moveend', rested)
    }
  }, [map, isLoaded, isMobile, root, toolbar, interactions, duration])

  useEffect(() => {
    wanted.current = lng === undefined || lat === undefined ? null : { lng, lat }
    if (wanted.current) refresh.current?.()
  }, [lng, lat])
}
