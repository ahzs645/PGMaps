import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { useImageryFrameHandoffs } from '@/components/ui/imagery-timeline'
import {
  formatResolution,
  todayIsoDate,
  type ImageryCapture,
  type ImageryFeedContext,
  type ImageryPlace,
} from '@/lib/imageryFeeds/feed'
import { imageryPlace } from '@/lib/imageryFeeds/timeline'
import { WAYBACK_FEED, type WaybackFrame } from '@/lib/imageryFeeds/waybackFeed'
import { niceDate } from './dates'
import { NO_IMAGERY, type ImageryState, type Photo } from './variants/imagery'

const contextFor = (signal: AbortSignal): ImageryFeedContext => ({
  signal,
  fetch: (input, init) => fetch(input, init),
  today: todayIsoDate(),
})
const reasonOf = (reason: unknown) => (reason instanceof Error ? reason.message : 'Could not read Esri Wayback.')

type Spot = ImageryPlace & { key: string }
const detailOf = (capture: ImageryCapture) =>
  [capture.resolutionM && formatResolution(capture.resolutionM), capture.provider].filter(Boolean).join(', ')

/** The distinct photos behind the releases that changed a spot, in the order they were taken. */
export function photosOf(captures: readonly { release: string; capture: ImageryCapture | null }[]): Photo[] {
  const byDate = new Map<string, Photo>()
  for (const { release, capture } of captures)
    if (capture?.date && !byDate.has(capture.date))
      byDate.set(capture.date, { release, date: capture.date, detail: detailOf(capture) })
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * Esri's Wayback releases for the imagery scrubbers: which of them change the marked spot, what each
 * captured there, and the hand-off that keeps the last picture up until the next has its tiles.
 * The feed itself is `WAYBACK_FEED`; this asks it for whole lists, where the app's own timeline
 * shows one frame's answers at a time.
 */
export function useWayback(
  map: MapLibreMap | null,
  active: boolean,
  release: string | null,
  /** The spot asked about, on screen. Keep it stable between renders. */
  middleOf: (map: MapLibreMap) => [x: number, y: number],
) {
  const [frames, setFrames] = useState<WaybackFrame[]>([])
  const [problem, setProblem] = useState('')
  const [spot, setSpot] = useState<Spot | null>(null)
  const [changes, setChanges] = useState<{ key: string; ids: string[] } | null>(null)
  const [photos, setPhotos] = useState<{ key: string; list: Photo[] | null } | null>(null)
  const [wantsPhotos, setWantsPhotos] = useState(false)
  const [capture, setCapture] = useState<{ key: string; value: ImageryCapture | null } | null>(null)

  const listed = frames.length > 0
  useEffect(() => {
    if (!active || listed) return
    const controller = new AbortController()
    WAYBACK_FEED.listFrames!(contextFor(controller.signal)).then(
      (list) => !controller.signal.aborted && setFrames(list as WaybackFrame[]),
      (reason) => !controller.signal.aborted && setProblem(reasonOf(reason)),
    )
    return () => controller.abort()
  }, [active, listed])

  useEffect(() => {
    if (!map || !active) return
    const settle = () => {
      if (map.isMoving()) return
      const { lng, lat } = map.unproject(middleOf(map))
      const next = imageryPlace(WAYBACK_FEED, lng, lat, map.getZoom())
      setSpot((last) => (last?.key === next.key ? last : next))
    }
    settle()
    map.on('moveend', settle)
    return () => {
      map.off('moveend', settle)
    }
  }, [map, active, middleOf])

  const key = spot?.key
  useEffect(() => {
    if (!active || !spot || !frames.length) return
    const controller = new AbortController()
    WAYBACK_FEED.framesChangingAt!(frames, spot, contextFor(controller.signal)).then(
      (list) => !controller.signal.aborted && setChanges({ key: spot.key, ids: list.map(({ id }) => id) }),
      // Unanswered, every release stays on offer.
      () => undefined,
    )
    return () => controller.abort()
  }, [active, spot, frames])

  const known = changes?.key === key ? changes : null
  useEffect(() => {
    if (!active || !wantsPhotos || !spot || !known) return
    const controller = new AbortController()
    const context = contextFor(controller.signal)
    Promise.all(
      known.ids.map(async (id) => ({
        release: id,
        capture: await WAYBACK_FEED.captureAt!(frames.find((frame) => frame.id === id)!, spot, context).catch(
          () => null,
        ),
      })),
    ).then((captures) => {
      if (controller.signal.aborted) return
      const list = photosOf(captures)
      setPhotos({ key: spot.key, list: list.length ? list : null })
    })
    return () => controller.abort()
  }, [active, wantsPhotos, spot, known, frames])

  const frame = useMemo(() => frames.find(({ id }) => id === release) ?? null, [frames, release])
  const handoffs = useImageryFrameHandoffs('dev-timelines-imagery', active ? frame : null)
  const shown = handoffs[0].state.shown?.key ?? null

  // What the picture on the map is, once it has stayed a moment.
  const captureKey = shown && key ? `${shown} ${key}` : null
  useEffect(() => {
    if (!active || !captureKey || !spot) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      const drawn = frames.find(({ id }) => id === shown)
      if (!drawn) return
      WAYBACK_FEED.captureAt!(drawn, spot, contextFor(controller.signal)).then(
        (value) => !controller.signal.aborted && setCapture({ key: captureKey, value }),
        () => undefined,
      )
    }, 250)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [active, captureKey, spot, frames, shown])

  // Releases already drawn at this spot: their tiles are in the browser's cache.
  const [drawn, setDrawn] = useState<{ key: string | undefined; ids: ReadonlySet<string> }>({
    key: undefined,
    ids: new Set(),
  })
  if (shown && (drawn.key !== key || !drawn.ids.has(shown)))
    setDrawn({ key, ids: new Set(drawn.key === key ? [...drawn.ids, shown] : [shown]) })

  const askForPhotos = useCallback(() => setWantsPhotos(true), [])
  const state = useMemo<ImageryState>(() => {
    if (!frames.length) return { ...NO_IMAGERY, problem }
    const local = new Set(known?.ids)
    const read = capture?.key === captureKey ? capture?.value : null
    const own = photos?.key === key ? photos : null
    return {
      releases: frames.map(({ id, date }) => ({ id, date, changes: local.has(id) })),
      checked: !!known,
      photos: own?.list ?? null,
      photosFailed: own?.list === null,
      shown,
      ready: drawn.ids,
      capture: read?.date
        ? `The photo here was taken ${niceDate(read.date)}${detailOf(read) && `, ${detailOf(read)}`}.`
        : '',
      problem,
      askForPhotos,
    }
  }, [frames, problem, known, capture, captureKey, photos, key, shown, drawn.ids, askForPhotos])
  return { state, handoffs }
}
