/**
 * A STAC API item search (https://api.stacspec.org/v1.0.0/item-search), with paging: the first page is
 * a POST to `/search`; each next page follows the answer's `next` link, as a POST of the body the link
 * carries (pgstac's token) or a GET of its address. Reading stops at `maxItems` or `maxPages`, and the
 * answer says whether it stopped early, so a caller never presents a cut list as complete.
 *
 * Only what every STAC API answers is read here; what an item means is the caller's
 * (`src/lib/lidar/stacCatalogue.ts`). Sentinel-2's search (`src/lib/sentinel2/stac.ts`) is one page by
 * design and stays its own. DOM- and network-free: `fetch` is passed in.
 */
import type { Geometry } from 'geojson'

/** West, south, east, north in degrees. */
export type StacBbox = [number, number, number, number]

export interface StacSearchBody {
  collections: string[]
  bbox?: StacBbox
  /** A GeoJSON geometry in degrees; the server tests each item's footprint against it. */
  intersects?: Geometry
  /** One instant, or `from/to` with `..` for an open end (RFC 3339). */
  datetime?: string
  /** Items a page. */
  limit?: number
  /** The fields extension: what to leave out of each item (big geometries, schemas). */
  fields?: { include?: string[]; exclude?: string[] }
  sortby?: { field: string; direction: 'asc' | 'desc' }[]
}

export interface StacAsset {
  href: string
  type?: string
  title?: string
  roles?: string[]
  [key: string]: unknown
}

export interface StacItem {
  id: string
  collection?: string
  bbox?: number[]
  geometry?: Geometry | null
  properties: Record<string, unknown>
  assets: Record<string, StacAsset>
}

export interface StacSearchResult {
  items: StacItem[]
  /** Pages read. */
  pages: number
  /** True when `maxItems` or `maxPages` stopped the read with more pages left. */
  truncated: boolean
}

export type StacFetch = (input: string, init?: RequestInit) => Promise<Response>

export class StacSearchError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message)
    this.name = 'StacSearchError'
  }
}

type NextLink = { rel?: unknown; href?: unknown; method?: unknown; body?: unknown; merge?: unknown }

const isItem = (value: unknown): value is StacItem => {
  const item = value as Partial<StacItem> | null
  return (
    !!item &&
    typeof item.id === 'string' &&
    !!item.properties &&
    typeof item.properties === 'object' &&
    !!item.assets &&
    typeof item.assets === 'object'
  )
}

/** The next page's request from an answer, or null on the last page. */
export function nextRequest(
  answer: unknown,
  previous: { url: string; body: Record<string, unknown> | null },
): { url: string; body: Record<string, unknown> | null } | null {
  const links = (answer as { links?: unknown })?.links
  if (!Array.isArray(links)) return null
  const next = (links as NextLink[]).find((link) => link?.rel === 'next')
  if (!next || typeof next.href !== 'string' || !/^https?:\/\//.test(next.href)) return null
  const method = typeof next.method === 'string' ? next.method.toUpperCase() : 'GET'
  if (method === 'POST') {
    const carried = next.body && typeof next.body === 'object' ? (next.body as Record<string, unknown>) : {}
    const body = next.merge === true && previous.body ? { ...previous.body, ...carried } : carried
    return { url: next.href, body }
  }
  return { url: next.href, body: null }
}

/** One page: its items and the next request. */
async function readPage(
  request: { url: string; body: Record<string, unknown> | null },
  fetch: StacFetch,
  signal?: AbortSignal,
) {
  const response = await fetch(
    request.url,
    request.body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/geo+json' },
          body: JSON.stringify(request.body),
          signal,
        }
      : { headers: { Accept: 'application/geo+json' }, signal },
  )
  if (!response.ok) throw new StacSearchError(`The STAC search answered ${response.status}.`, response.status)
  const answer = (await response.json()) as unknown
  const features = (answer as { features?: unknown })?.features
  if (!Array.isArray(features)) throw new StacSearchError('The STAC search returned an unreadable answer.')
  return { items: features.filter(isItem), next: nextRequest(answer, request) }
}

/**
 * Every item a search matches, page after page, up to `maxItems` (default 2,000) and `maxPages`
 * (default 20). `api` is the API's root (`https://images.a11s.one`).
 */
export async function searchStac(
  api: string,
  body: StacSearchBody,
  {
    fetch,
    signal,
    maxItems = 2_000,
    maxPages = 20,
  }: { fetch: StacFetch; signal?: AbortSignal; maxItems?: number; maxPages?: number },
): Promise<StacSearchResult> {
  let request: { url: string; body: Record<string, unknown> | null } | null = {
    url: `${api.replace(/\/$/, '')}/search`,
    body: { ...body } as Record<string, unknown>,
  }
  const items: StacItem[] = []
  let pages = 0
  while (request) {
    if (pages >= maxPages || items.length >= maxItems)
      return { items: items.slice(0, maxItems), pages, truncated: true }
    const page = await readPage(request, fetch, signal)
    pages++
    items.push(...page.items)
    request = page.next
  }
  const truncated = items.length > maxItems
  return { items: items.slice(0, maxItems), pages, truncated }
}
