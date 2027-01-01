import { useEffect, useState, useMemo, useCallback, useRef } from 'react'
import {
  formatResolution,
  placeKeyOf,
  shownChange,
  todayIsoDate,
  type ImageryCapture,
  type ImageryFeed,
  type ImageryFeedContext,
  type ImageryFrame,
  type ImageryPlace,
} from '@/lib/imageryFeeds/feed'
/** A capture record is asked for once the frame has stayed this long, so a scrub asks once, ms. */
export const IMAGERY_CAPTURE_DELAY_MS = 150
/** Places whose local changes are kept for the session, per feed. */
export const IMAGERY_PLACE_CACHE_SIZE = 64
/** Capture records kept for the session, per feed. */
export const IMAGERY_CAPTURE_CACHE_SIZE = 256

/** "Mar 28": a frame inside an opened period. Frame dates are UTC days. */
const DAY_LABEL = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' })
/** "Nov 2026": a month on the axis of a daily feed. */
const MONTH_LABEL = new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric', timeZone: 'UTC' })

export type PlaceState = ImageryPlace & { key: string }

// About 10 m: closer than that, no record a timeline shows can differ.
export function imageryPlace(feed: ImageryFeed, longitude: number, latitude: number, level: number): PlaceState {
  const zoom = Math.round(Math.min(level, feed.placeMaxZoom))
  const lon = Number(longitude.toFixed(4))
  const lat = Number(latitude.toFixed(4))
  return { lon, lat, zoom, key: placeKeyOf(feed, { lon, lat, zoom }) }
}

/** Insertion-ordered cache that forgets its oldest entry past `limit`. */
function remember<V>(cache: Map<string, V>, key: string, value: V, limit: number) {
  cache.delete(key)
  cache.set(key, value)
  if (cache.size > limit) cache.delete(cache.keys().next().value as string)
}

const message = (reason: unknown, fallback: string) => (reason instanceof Error ? reason.message : fallback)

type CaptureState =
  | { key: string; state: 'read'; value: ImageryCapture | null }
  | { key: string; state: 'error'; message: string }

export type ImageryTimelineCapture =
  | null
  | { state: 'none' }
  | { state: 'reading'; previous: ImageryCapture | null }
  | CaptureState

/**
 * The timeline's state for one feed: its frames, the one chosen, the frames that change the picture
 * at the map centre (when the feed can say), and what the shown frame captured there (when it can).
 * A new feed starts again from its newest frame. `fetcher` is for tests.
 */
export function useImageryTimelineAt<S>(
  feed: ImageryFeed<S>,
  active: boolean,
  place: PlaceState | null,
  fetcher: typeof fetch = fetch,
) {
  // Everything below belongs to one feed; a new feed starts clean in the same render.
  const [owner, setOwner] = useState(feed)
  // The last list and the area it was made for ('all' for a feed whose dates do not depend on place).
  const [listed, setListed] = useState<{ area: string; frames: ImageryFrame<S>[] } | null>(null)
  // The render that notices a new feed still holds the old feed's list: never hand it to the new feed.
  const ownList = owner === feed ? listed : null
  const frames = useMemo(() => ownList?.frames ?? [], [ownList])
  const [failure, setFailure] = useState<{ area: string; message: string } | null>(null)
  // The frame the person chose; null follows the newest. In "changes here" mode the map shows the
  // change in effect at that frame's date, which is the same picture. Its date carries the choice
  // across a new list, where a located feed's ids change.
  const [selected, setSelected] = useState<{ id: string; date: string } | null>(null)
  const [localOnly, setLocalOnly] = useState(true)
  const [openPeriod, setOpenPeriod] = useState<string | null>(null)
  if (owner !== feed) {
    setOwner(feed)
    setListed(null)
    setFailure(null)
    setSelected(null)
    setOpenPeriod(null)
  }
  const placeRef = useRef(place)
  useEffect(() => {
    placeRef.current = place
  })
  const fetcherRef = useRef(fetcher)
  useEffect(() => {
    fetcherRef.current = fetcher
  })
  const context = useCallback(
    (signal: AbortSignal): ImageryFeedContext => ({
      signal,
      // Called as `context.fetch(…)` by a feed: the browser's fetch refuses any `this` but the window.
      fetch: (input, init) => {
        const fetcher = fetcherRef.current
        return fetcher(input, init)
      },
      today: todayIsoDate(),
    }),
    [],
  )

  // A located feed lists at the map centre and again only in another area; the rest list once.
  const located = !!feed.listFramesAt
  const area = !located ? 'all' : place && feed.listAreaKey ? `${feed.id}|${feed.listAreaKey(place)}` : null
  const listedArea = listed?.area ?? null
  const failedArea = failure?.area ?? null
  useEffect(() => {
    const at = placeRef.current
    if (!active || !area || area === listedArea || area === failedArea) return
    const controller = new AbortController()
    const list = feed.listFramesAt
      ? at
        ? feed.listFramesAt(at, context(controller.signal))
        : Promise.resolve([])
      : feed.listFrames
        ? feed.listFrames(context(controller.signal))
        : Promise.reject(new Error(`${feed.label} lists no imagery dates.`))
    list.then(
      (oldestFirst) => {
        if (controller.signal.aborted) return
        if (oldestFirst.length) {
          setListed({ area, frames: oldestFirst })
          setFailure(null)
        } else
          setFailure({
            area,
            message: located ? `${feed.label} has no imagery here.` : `${feed.label} offers no imagery dates.`,
          })
      },
      (reason) => {
        if (!controller.signal.aborted) setFailure({ area, message: message(reason, `Could not load ${feed.label}.`) })
      },
    )
    return () => controller.abort()
  }, [active, feed, area, listedArea, failedArea, located, context])
  // A failure here reads as an error only while there is nothing to show; otherwise the last list stays.
  const error = failure && failure.area === area ? failure.message : ''

  // ------ the frames that change the picture at the map centre --------------

  // Keyed by feed and place, so feeds never share an answer.
  const localCache = useRef(new Map<string, ImageryFrame<S>[]>())
  // The last finished place is kept while the next one is checked, so the list never empties.
  const [local, setLocal] = useState<{ key: string; changes: ImageryFrame<S>[] } | null>(null)
  const [localError, setLocalError] = useState<{ key: string; message: string } | null>(null)
  const [localAttempt, setLocalAttempt] = useState(0)
  const checksPlaces = !!feed.framesChangingAt
  const placeKey = place ? `${feed.id}|${place.key}` : undefined
  useEffect(() => {
    const at = placeRef.current
    if (!active || !checksPlaces || !frames.length || !placeKey || !at || !feed.framesChangingAt) return
    const controller = new AbortController()
    const cached = localCache.current.get(placeKey)
    if (cached) {
      queueMicrotask(() => {
        if (!controller.signal.aborted) setLocal({ key: placeKey, changes: cached })
      })
      return () => controller.abort()
    }
    feed.framesChangingAt(frames, at, context(controller.signal)).then(
      (changes) => {
        if (controller.signal.aborted) return
        remember(localCache.current, placeKey, changes, IMAGERY_PLACE_CACHE_SIZE)
        setLocal({ key: placeKey, changes })
      },
      (reason) => {
        if (!controller.signal.aborted)
          setLocalError({ key: placeKey, message: message(reason, 'Could not check this spot.') })
      },
    )
    return () => controller.abort()
  }, [active, checksPlaces, feed, frames, placeKey, localAttempt, context])

  const localFailed = localError && localError.key === placeKey && local?.key !== placeKey ? localError : null
  const localChecking = checksPlaces && !!placeKey && !!frames.length && local?.key !== placeKey && !localFailed
  const ownLocal = local && local.key.startsWith(`${feed.id}|`) ? local : null
  const changes = ownLocal?.changes.length ? ownLocal.changes : null
  const filtering = localOnly && !!changes
  const shown = filtering ? changes : frames

  const chosen =
    (selected &&
      (frames.find((entry) => entry.id === selected.id) ??
        (located ? shownChange(frames, selected.date) : undefined))) ??
    frames[frames.length - 1]
  const frame = chosen && (filtering ? shownChange(shown, chosen.date) : chosen)

  // A period (a year, or a month for a daily feed) the timeline is opened on by clicking its label.
  // It holds only while that period has two or more entries and the shown frame is in it.
  const periodOf = useCallback((date: string) => date.slice(0, feed.period === 'year' ? 4 : 7), [feed.period])
  const periodEntries = useMemo(
    () => (openPeriod ? shown.filter((entry) => periodOf(entry.date) === openPeriod) : shown),
    [shown, openPeriod, periodOf],
  )
  const period =
    openPeriod && periodEntries.length > 1 && frame && periodOf(frame.date) === openPeriod ? openPeriod : null
  const entries = period ? periodEntries : shown

  const index = frame ? Math.max(0, entries.indexOf(frame)) : 0
  const entriesRef = useRef(entries)
  useEffect(() => {
    entriesRef.current = entries
  })
  const setIndex = useCallback((next: number) => {
    const entry = entriesRef.current[next]
    if (entry) setSelected({ id: entry.id, date: entry.date })
  }, [])

  // An axis label: across periods, a period opens on its first entry (one with a single entry is
  // just selected); in an opened period, a date selects that frame.
  const selectTick = useCallback(
    (next: number) => {
      const entry = entriesRef.current[next]
      if (!entry) return
      setSelected({ id: entry.id, date: entry.date })
      if (period) return
      const tickPeriod = periodOf(entry.date)
      const many = entriesRef.current.filter((e) => periodOf(e.date) === tickPeriod).length > 1
      setOpenPeriod(many ? tickPeriod : null)
    },
    [period, periodOf],
  )

  const buckets = useMemo(
    () =>
      entries.map(({ id, date }, i) => {
        const day = new Date(date)
        const entryPeriod = periodOf(date)
        const periodStart = period ? true : entryPeriod !== (i > 0 ? periodOf(entries[i - 1].date) : null)
        const periodLabel = feed.period === 'year' ? entryPeriod : MONTH_LABEL.format(day)
        return {
          key: id,
          label: date,
          tickLabel: period ? DAY_LABEL.format(day) : periodStart ? periodLabel : date.slice(5),
          periodStart,
          start: day,
          end: day,
        }
      }),
    [entries, period, periodOf, feed.period],
  )

  // ------ what the shown frame captured at the map centre -------------------

  const captureCache = useRef(new Map<string, ImageryCapture | null>())
  const [capture, setCapture] = useState<CaptureState | null>(null)
  const describable = !!frame && !!feed.captureAt && (feed.describes?.(frame) ?? true)
  const captureKey =
    describable && frame && place ? `${feed.id}|${frame.id}|${place.lon},${place.lat},${place.zoom}` : null
  const frameRef = useRef(frame)
  useEffect(() => {
    frameRef.current = frame
  })
  useEffect(() => {
    const at = placeRef.current
    const shownFrame = frameRef.current
    if (!active || !captureKey || !at || !shownFrame || !feed.captureAt) return
    const controller = new AbortController()
    const cached = captureCache.current.get(captureKey)
    const timer = setTimeout(
      () => {
        if (cached !== undefined) return setCapture({ key: captureKey, state: 'read', value: cached })
        feed.captureAt!(shownFrame, at, context(controller.signal)).then(
          (value) => {
            if (controller.signal.aborted) return
            remember(captureCache.current, captureKey, value, IMAGERY_CAPTURE_CACHE_SIZE)
            setCapture({ key: captureKey, state: 'read', value })
          },
          (reason) => {
            if (!controller.signal.aborted)
              setCapture({ key: captureKey, state: 'error', message: message(reason, 'Could not read the record.') })
          },
        )
      },
      cached !== undefined ? 0 : IMAGERY_CAPTURE_DELAY_MS,
    )
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [active, feed, captureKey, context])

  const captureState: ImageryTimelineCapture = !frame
    ? null
    : !describable
      ? { state: 'none' }
      : capture && capture.key === captureKey
        ? capture
        : {
            state: 'reading',
            // Another frame's record would date the wrong imagery: only the same frame's is kept.
            previous:
              capture?.state === 'read' && capture.key.startsWith(`${feed.id}|${frame.id}|`) ? capture.value : null,
          }

  return {
    feed: feed as ImageryFeed<unknown>,
    /** The frame the map draws. */
    frame,
    index,
    setIndex,
    buckets,
    selectTick,
    /** The period the timeline is opened on, or null for all of them. */
    period,
    closePeriod: () => setOpenPeriod(null),
    error,
    retry: () => setFailure(null),
    frameCount: frames.length,
    /** Frames that change the picture at the map centre, once read there; null before, or when the feed cannot say. */
    changeCount: ownLocal ? ownLocal.changes.length : null,
    localOnly,
    setLocalOnly,
    filtering,
    localChecking,
    localError: localFailed?.message ?? null,
    retryLocal: () => {
      setLocalError(null)
      setLocalAttempt((n) => n + 1)
    },
    capture: captureState,
  }
}

/** "Captured 2023-05-15 · 7.5 cm", with the supplier and source in its tooltip. */
export function captureText(capture: ImageryTimelineCapture) {
  if (!capture || capture.state === 'none' || capture.state === 'error') return null
  const record = capture.state === 'read' ? capture.value : capture.previous
  if (!record && capture.state === 'reading') return { text: 'Captured …', detail: '', reading: true }
  if (!record?.date) return null
  const text = [`Captured ${record.date}`, record.resolutionM ? formatResolution(record.resolutionM) : null]
  const detail = [record.provider, record.source].filter(Boolean).join(' · ')
  return { text: text.filter(Boolean).join(' · '), detail, reading: capture.state === 'reading' }
}
