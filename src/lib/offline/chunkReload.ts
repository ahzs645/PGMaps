/**
 * What to do when the page cannot load one of its own built files (docs/app-updates-and-caching.md,
 * **A tab open across a deploy**). Each deploy replaces the hashed files under `/assets/`, so a tab
 * opened before it asks for a file that is gone and GitHub Pages answers with its 404 page. The
 * browser keeps a failed `import()` for the life of the document, so only a reload can try again.
 *
 * DOM-free: the browser binding (`chunkReloadBrowser.ts`) passes in the clock, the stored marker
 * and whether the network answered.
 */

/** Session storage key holding the time of the last reload made for a missing file. */
export const CHUNK_RELOAD_MARKER_KEY = 'pgmaps.chunk-reload-at'

/**
 * A second failure this soon after a reload means the reload did not help (the files really are
 * missing, or something between the page and the site keeps answering with old ones): stop and say so.
 */
export const CHUNK_RELOAD_WINDOW_MS = 60_000

// The messages browsers and Vite give when a built file cannot be loaded. Browsers word a failed
// dynamic import differently, and Vite's preload helper reports a stylesheet it could not load.
const CHUNK_ERROR_MESSAGES = [
  'Failed to fetch dynamically imported module', // Chromium
  'error loading dynamically imported module', // Firefox
  'Importing a module script failed', // Safari
  'Unable to preload CSS for', // Vite, a stylesheet a chunk needs
]

/** Whether an error is a built file that could not be loaded, rather than a fault in the code. */
export function isChunkLoadError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const { message, name } = error as { message?: unknown; name?: unknown }
  if (name === 'ChunkLoadError') return true
  return typeof message === 'string' && CHUNK_ERROR_MESSAGES.some((known) => message.includes(known))
}

/** The time stored by the last reload, or null when none is stored or it does not read. */
export function readReloadMarker(stored: string | null): number | null {
  if (stored === null) return null
  const at = Number(stored)
  return Number.isFinite(at) && at > 0 ? at : null
}

export type ChunkFailureOutcome =
  /** Reload now; store `marker` first so the next failure can tell. */
  | { kind: 'reload'; marker: string }
  /** The page reloaded for this less than `CHUNK_RELOAD_WINDOW_MS` ago and it did not help. */
  | { kind: 'repeated' }
  /** No network: a reload would only bring back the stored page, or nothing. */
  | { kind: 'offline' }
  /** Session storage cannot be written, so a reload could not be kept from repeating. */
  | { kind: 'no-guard' }

export interface ChunkFailureFacts {
  now: number
  /** The stored marker's time (`readReloadMarker`), or null. */
  lastReloadAt: number | null
  /** Whether session storage can be written. */
  storageWritable: boolean
  /** Whether the site answered a request that no cache can answer. */
  networkReachable: boolean
}

/** Decide once, from the facts, whether to reload. Never a reload that could repeat. */
export function decideChunkFailure(facts: ChunkFailureFacts): ChunkFailureOutcome {
  if (!facts.storageWritable) return { kind: 'no-guard' }
  // A marker from the future (the clock was set back) counts as recent: better to stop once too
  // often than to reload in a loop.
  if (facts.lastReloadAt !== null && facts.now - facts.lastReloadAt < CHUNK_RELOAD_WINDOW_MS) {
    return { kind: 'repeated' }
  }
  if (!facts.networkReachable) return { kind: 'offline' }
  return { kind: 'reload', marker: String(facts.now) }
}

/** What the error screen says for each outcome that does not reload. */
export function chunkFailureMessage(kind: ChunkFailureOutcome['kind'] | 'reloading'): {
  title: string
  body: string
} {
  switch (kind) {
    case 'reload':
    case 'reloading':
      return {
        title: 'PGMaps has been updated',
        body: 'This tab was opened before the update and asked for a file the update replaced. Reloading the page to load the new version…',
      }
    case 'repeated':
      return {
        title: 'This page could not load its files',
        body: 'The page was reloaded to fetch the current version of PGMaps, and a file it needs still did not load. Reload again in a minute; if it keeps happening, the update may still be reaching the site.',
      }
    case 'offline':
      return {
        title: 'This part of PGMaps is not available offline',
        body: 'A file this page needs is not stored in this browser, and there is no connection to fetch it. Reconnect and reload the page.',
      }
    case 'no-guard':
      return {
        title: 'This page could not load its files',
        body: 'A file this page needs did not load, probably because PGMaps was updated while this tab was open. Reload the page to load the new version.',
      }
  }
}
