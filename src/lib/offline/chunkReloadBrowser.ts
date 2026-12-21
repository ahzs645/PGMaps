import {
  CHUNK_RELOAD_MARKER_KEY,
  decideChunkFailure,
  isChunkLoadError,
  readReloadMarker,
  type ChunkFailureOutcome,
} from './chunkReload'

/**
 * The browser half of `chunkReload.ts`: one decision per document, however many files fail at once.
 * `installChunkReload` (main.tsx) catches Vite's `vite:preloadError`; `ErrorBoundary` asks through
 * `recoverFromChunkError` for a failure React caught, and shows the outcome.
 */

let pending: Promise<ChunkFailureOutcome> | null = null

// Asked of the site, never of a cache: the service worker answers this file from the network only
// (`public/sw.js`), and `no-store` keeps the HTTP cache out of it. Any answer, a 404 included, means
// the site can be reached; a thrown fetch means it cannot, and the page is running from what the
// service worker holds.
async function siteReachable(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false
  try {
    await fetch(`${import.meta.env.BASE_URL}pluginWebUpdateNotice/web_version_by_plugin.json?t=${Date.now()}`, {
      cache: 'no-store',
    })
    return true
  } catch {
    return false
  }
}

function storedMarker(): { lastReloadAt: number | null; writable: boolean } {
  try {
    const lastReloadAt = readReloadMarker(window.sessionStorage.getItem(CHUNK_RELOAD_MARKER_KEY))
    window.sessionStorage.setItem(`${CHUNK_RELOAD_MARKER_KEY}.probe`, '1')
    window.sessionStorage.removeItem(`${CHUNK_RELOAD_MARKER_KEY}.probe`)
    return { lastReloadAt, writable: true }
  } catch {
    return { lastReloadAt: null, writable: false }
  }
}

async function decide(): Promise<ChunkFailureOutcome> {
  const { lastReloadAt, writable } = storedMarker()
  const networkReachable = writable ? await siteReachable() : false
  const outcome = decideChunkFailure({ now: Date.now(), lastReloadAt, storageWritable: writable, networkReachable })
  if (outcome.kind === 'reload') {
    try {
      window.sessionStorage.setItem(CHUNK_RELOAD_MARKER_KEY, outcome.marker)
    } catch {
      return { kind: 'no-guard' }
    }
    // A page that keeps work it has not stored asks through its own `beforeunload` handler here.
    window.location.reload()
  }
  return outcome
}

/** Decide what to do about a file that did not load; every caller in this document shares one answer. */
export function recoverFromChunkError(): Promise<ChunkFailureOutcome> {
  pending ??= decide()
  return pending
}

/** Catch a file Vite's preload helper could not load, wherever the import was made. */
export function installChunkReload(): () => void {
  const onPreloadError = (event: Event) => {
    const payload = (event as Event & { payload?: unknown }).payload
    if (!isChunkLoadError(payload)) return
    // The import still rejects (the event is not cancelled), so an error boundary or the caller's
    // own catch shows what happened while this decides.
    void recoverFromChunkError()
  }
  window.addEventListener('vite:preloadError', onPreloadError)
  return () => window.removeEventListener('vite:preloadError', onPreloadError)
}
