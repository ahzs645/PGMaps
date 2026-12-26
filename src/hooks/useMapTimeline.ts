import { useCallback, useMemo, useState } from 'react'
import {
  mapTimeline,
  readTimelineLink,
  type Span,
  type TimelineLink,
  type TimelineMapId,
  type TimelineStep,
  type TimelineView,
} from '@/lib/mapApps/mapTimelines'
import { useTimelineView } from '@/lib/mapApps/useTimelineView'

export interface MapTimelineState {
  id: TimelineMapId
  open: boolean
  /** Buckets, position and the days covered. Undefined until the map's records are in. */
  view: TimelineView | undefined
  /** The days the map keeps: undefined while the timeline is closed. */
  span: Span | undefined
  window: number
  /** What the page's address holds: undefined while the timeline is closed. */
  link: TimelineLink | undefined
  /** `2024`, `2024-03`, or the first day of a week. */
  setDate: (date: string) => void
  setWindow: (size: number) => void
  toggle: () => void
  /** Close and forget the date, so it reopens on the latest records. */
  close: () => void
}

/**
 * A map's timeline: whether it is open, its date and its window. The step, window choices and opening
 * window come from `mapTimelines.ts`, which PGMaps Field reads too. `range` is the first and last day with
 * records; `opensWith` is the page's address when this map is the one it opened on.
 */
export function useMapTimeline(
  id: TimelineMapId,
  range: Span | undefined,
  opensWith?: URLSearchParams | null,
  step: TimelineStep = mapTimeline(id).step,
): MapTimelineState {
  const [{ open, date, window }, set] = useState(() => {
    const link = opensWith ? readTimelineLink(id, opensWith) : undefined
    return { open: !!link?.date, date: link?.date ?? '', window: link?.window ?? mapTimeline(id).opening }
  })
  const view = useTimelineView(step, range, date, window)
  const setDate = useCallback((next: string) => set((old) => ({ ...old, date: next })), [])
  const setWindow = useCallback((size: number) => set((old) => ({ ...old, window: size })), [])
  const toggle = useCallback(() => set((old) => ({ ...old, open: !old.open })), [])
  const close = useCallback(() => set((old) => ({ ...old, open: false, date: '' })), [])
  return useMemo(
    () => ({
      id,
      open,
      view,
      span: open ? view?.span : undefined,
      window,
      link: open ? { date: view?.date ?? date, window } : undefined,
      setDate,
      setWindow,
      toggle,
      close,
    }),
    [id, open, view, date, window, setDate, setWindow, toggle, close],
  )
}
