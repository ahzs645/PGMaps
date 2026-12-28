import { useMemo, useState } from 'react'
import {
  hasTimeline,
  mapTimeline,
  readTimelineLink,
  type Span,
  type TimelineMapId,
  type TimelineView,
} from '@/lib/mapApps/mapTimelines'
import type { MapAppId } from '@/lib/mapApps/catalogue'
import type { MapLink } from './mapLink'

type Position = { open: boolean; date: string; window: number }

/** Where each map's timeline stands. A map keeps its place while another is open. */
export function useTimelineControl(id: MapAppId | undefined, link?: MapLink) {
  const [positions, set] = useState<Partial<Record<TimelineMapId, Position>>>({})
  const [seen, see] = useState<MapLink>()
  if (link && link !== seen) {
    see(link)
    const target = link.id
    if (hasTimeline(target)) {
      const { date, window } = readTimelineLink(target, link.params)
      set((old) => ({ ...old, [target]: { open: !!date, date, window } }))
    }
  }
  return useMemo(() => {
    if (!hasTimeline(id)) return
    const position = positions[id] ?? { open: false, date: '', window: mapTimeline(id).opening }
    const edit = (change: (old: Position) => Partial<Position>) =>
      set((old) => {
        const from = old[id] ?? { open: false, date: '', window: mapTimeline(id).opening }
        return { ...old, [id]: { ...from, ...change(from) } }
      })
    return {
      id,
      ...position,
      setDate: (date: string) => edit(() => ({ date })),
      setWindow: (window: number) => edit(() => ({ window })),
      toggle: () => edit(({ open }) => (open ? { open: false, date: '' } : { open: true })),
      /** Forget the date too, so it reopens on the latest records. */
      close: () => edit(() => ({ open: false, date: '' })),
      /** Open at a date chosen elsewhere, such as a bar of a chart. */
      show: (date: string) => edit(() => ({ open: true, date })),
    }
  }, [id, positions])
}
export type TimelineControl = NonNullable<ReturnType<typeof useTimelineControl>>

/** What one map gives the timeline control to draw. */
export type TimelineModel = {
  /** Undefined while the dated records are being read. */
  view?: TimelineView
  /** Value of each bar, under the buckets' keys. */
  counts?: ReadonlyMap<string, number>
  /** What the map shows now. */
  summary?: string
  /** One date at a time: the map's window choices do not apply to what it shows. */
  single?: boolean
  /** The dated records, when they are read only once the timeline opens. */
  loading?: string
  failed?: boolean
  retry?(): void
  /** The parts of a record that is read one part at a time, such as the drought years. */
  parts?: { value: string; options: string[] }
}

/** The days an open timeline keeps. */
export const openSpan = (control: TimelineControl | undefined, view: TimelineView | undefined): Span | undefined =>
  control?.open ? view?.span : undefined
/** What a link holds for a map's timeline: nothing while it is closed. */
export const timelineLink = (control: TimelineControl | undefined, view: TimelineView | undefined) =>
  control?.open ? { date: view?.date ?? control.date, window: control.window } : undefined
