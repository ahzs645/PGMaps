import { lngLatToMercator } from '@pgmaps/geo-toolkit/terrain'
import {
  parseWaybackTilemap,
  parseWaybackCapture,
  readWaybackJson,
  waybackCaptureUrl,
  waybackMetadataLayer,
  waybackTilemapUrl,
  WAYBACK_MAX_TILE_ZOOM,
  WAYBACK_SPOT_TIMEOUT_MS,
  type WaybackRelease,
} from '@/lib/wayback'
import type { ImageryCapture } from '@/lib/imageryFeeds/feed'
import { WAYBACK_FEED, type WaybackFrame } from '@/lib/imageryFeeds/waybackFeed'
import type { Point } from '../overview/location/site'

export interface DatedImagery {
  release: WaybackRelease
  /** Null where Esri records nothing or did not answer. */
  capture: ImageryCapture | null
  /** Other pictures of this place whose photo date did not arrive, so one of them may be closer. */
  undated: number
}

type Dated = Omit<DatedImagery, 'undated'>

const PATIENCE_MS = 3_000

const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000

/**
 * The picture taken closest to a day. A release dates the whole mosaic and can hold a photo that is years old, so the
 * photo's own date decides wherever Esri records one. Equal photos, and photos of unknown age, go by release date.
 */
export function closestImagery(options: readonly Dated[], day: string): Dated | null {
  const dated = options.filter(({ capture }) => capture?.date)
  const age = ({ release, capture }: Dated) => days((dated.length && capture?.date) || release.date, day)
  return (
    [...(dated.length ? dated : options)].sort(
      (a, b) => age(a) - age(b) || days(a.release.date, day) - days(b.release.date, day),
    )[0] ?? null
  )
}

/** No release holds a photo taken after it came out, so one from long before the survey can be passed over undated. */
function mayBeCloser({ release }: Dated, best: Dated | null, day: string) {
  const taken = best?.capture?.date
  return !taken || release.date >= day || days(release.date, day) <= days(taken, day)
}

/** Without cookies or the page's address. A tile or a date needs neither. */
export const plainFetch: typeof fetch = (url, init) =>
  fetch(url, { ...init, credentials: 'omit', referrerPolicy: 'no-referrer' })

/** Reads the catalogue, the releases that changed this spot, and each one's photo date. */
export async function findImagery([lon, lat]: Point, day: string, signal: AbortSignal): Promise<DatedImagery> {
  const context = { signal, fetch: plainFetch, today: day }
  const place = { lon, lat, zoom: WAYBACK_MAX_TILE_ZOOM }
  const frames = (await WAYBACK_FEED.listFrames!(context)) as WaybackFrame[]
  // The archive can still be drawn when its index or its photo dates do not answer.
  const changes = await WAYBACK_FEED.framesChangingAt!(frames, place, context).catch(() => [])
  const spot = changes.length ? changes : frames
  const ask = (frame: WaybackFrame) => WAYBACK_FEED.captureAt!(frame, place, context)
  // The date service now and then leaves a request hanging, while a second one is usually answered at once.
  const read = async (frame: WaybackFrame) => {
    const first = ask(frame)
    const answered = first.then(
      () => true,
      () => false,
    )
    try {
      if (await Promise.race([answered, new Promise<false>((done) => setTimeout(done, PATIENCE_MS, false))]))
        return await first
      const second = ask(frame)
      return await Promise.race([first.catch(() => second), second.catch(() => first)])
    } catch {
      return null
    }
  }
  const options: Dated[] = spot.map(({ source }) => ({ release: source, capture: null }))
  const open = new Set(changes.length ? options : [])
  const failed = new Set<Dated>()
  let best = closestImagery(options, day)
  await new Promise<void>((done) => {
    const check = () => {
      best = closestImagery(options, day)
      if (signal.aborted || ![...open].some((option) => mayBeCloser(option, best, day))) done()
    }
    check()
    for (const [i, option] of options.entries())
      if (open.has(option))
        void read(spot[i]).then((capture) => {
          open.delete(option)
          option.capture = capture
          if (!capture?.date) failed.add(option)
          check()
        })
  })
  signal.throwIfAborted()
  if (!best) throw Error('Esri has no imagery here.')
  const undated = [...failed].filter((option) => option !== best && mayBeCloser(option, best, day)).length
  return { ...best, undated }
}

/**
 * The sharpest level up to zoom 20 that shows the same photo as the wider picture. Releases mix sources: closer in, Esri
 * can switch to another photo, years older or newer, which would stand as a patch in the middle under the wrong date.
 */
export async function detailZoom({ release, capture }: Dated, [lon, lat]: Point, signal: AbortSignal) {
  const wide = waybackCaptureUrl(release, lon, lat, WAYBACK_MAX_TILE_ZOOM)
  if (!wide || !capture?.date) return null
  const read = (url: string) => readWaybackJson(url, signal, WAYBACK_SPOT_TIMEOUT_MS, plainFetch)
  for (const z of [20, 19]) {
    const [x, y] = lngLatToMercator(lon, lat).map((at) => Math.floor(at * 2 ** z))
    try {
      // Each metadata layer describes one zoom level, and the numbers fall as the zoom rises.
      const layer = waybackMetadataLayer(WAYBACK_MAX_TILE_ZOOM)
      const close = wide.replace(`/${layer}/query?`, `/${layer - (z - WAYBACK_MAX_TILE_ZOOM)}/query?`)
      const [tile, photo] = await Promise.all([read(waybackTilemapUrl(release.id, { z, x, y })), read(close)])
      const same = parseWaybackCapture(photo)
      if (parseWaybackTilemap(tile, release.id).exists && same?.date === capture.date && same.source === capture.source)
        return z
    } catch {
      signal.throwIfAborted()
    }
  }
  return null
}
