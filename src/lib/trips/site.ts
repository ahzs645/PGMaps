/**
 * A site that publishes its trip: typing its plain address opens it. The site keeps a share file
 * (the `trip-plan` envelope, `share.ts`) at `trip.pgmaps.json` beside its page, readable from other
 * sites over HTTPS. One that cannot be read that way may instead send its visitor here with the trip
 * in the link, when opened at `#pgmaps`. Pure: `fetch` is passed in, and nothing is asked before the
 * person opens the address.
 */
import { SHARE_FRAGMENT, readShareFile } from '../share/envelope'
import { readSharedTrip } from './share'

export const SITE_TRIP_FILE = 'trip.pgmaps.json'
export const SITE_HANDOFF = '#pgmaps'
const MAX_FILE_CHARS = 256_000
const WAIT_MS = 15_000

export interface TripSite {
  host: string
  /** The share file. */
  file: string
  /** The site's own page, asked to send the visitor back with its trip. */
  handoff: string
}

/** Reads a typed site address (`example.com`, `https://example.com/seoul/`), not a link to a file or a share. */
export function tripSite(text: string): TripSite | null {
  const typed = text.trim()
  if (!typed || /\s/.test(typed) || typed.includes(SHARE_FRAGMENT)) return null
  const schemed = /^[a-z][a-z\d+.-]*:/i.test(typed)
  if (schemed && !/^https?:\/\//i.test(typed)) return null
  let url: URL
  try {
    url = new URL(schemed ? typed : 'http://' + typed)
  } catch {
    return null
  }
  const { hostname, port, username, password, pathname, search } = url
  if (username || password || port || search) return null
  if (!/^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z][a-z\d-]*[a-z\d]$/i.test(hostname)) return null
  if (/\.[a-z\d]+$/i.test(pathname)) return null
  const page = hostname + (pathname.endsWith('/') ? pathname : pathname + '/')
  return {
    host: hostname,
    file: 'https://' + page + SITE_TRIP_FILE,
    handoff: url.protocol + '//' + page + SITE_HANDOFF,
  }
}

/** True for a site's plain address, where a file link is also possible (Mini maps): that can only be a trip. */
export function isTripSiteAddress(text: string): boolean {
  const site = tripSite(text)
  return !!site && site.file === `https://${site.host}/${SITE_TRIP_FILE}`
}

export class SiteTripError extends Error {
  readonly site: TripSite
  constructor(site: TripSite) {
    super(`Could not read a trip from ${site.host}.`)
    this.site = site
  }
}

export async function fetchSiteTrip(site: TripSite, fetcher: typeof fetch) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), WAIT_MS)
  try {
    const response = await fetcher(site.file, { signal: controller.signal, credentials: 'omit' })
    if (!response.ok) throw Error(String(response.status))
    const text = await response.text()
    if (text.length > MAX_FILE_CHARS) throw Error('Too large')
    const envelope = readShareFile(text)
    readSharedTrip(envelope)
    return envelope
  } catch {
    throw new SiteTripError(site)
  } finally {
    clearTimeout(timer)
  }
}
