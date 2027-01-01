import { object } from '@/lib/jsonGuards'
import type { FetchFn } from '@/lib/state/services'

/** One public feed's JSON. A server error, or an ArcGIS error sent with a 200, throws. */
export async function feedJson(fetch: FetchFn, signal: AbortSignal, url: string) {
  const response = await fetch(url, { signal })
  if (!response.ok) throw Error(`The source returned HTTP ${response.status}.`)
  const data = object(await response.json(), 'Feed response')
  if (data.error) throw Error('The source rejected the query.')
  // This dates the response on the service, never an observation or an individual permit.
  const modified = Date.parse(response.headers.get('Last-Modified') ?? '')
  return { data, modified: Number.isFinite(modified) ? modified : null }
}

export function feedFeatures(data: Record<string, unknown>) {
  if (!Array.isArray(data.features)) throw Error('The source returned no list of records.')
  return data.features.map((feature: unknown) => object(feature, 'Feed record'))
}

export const isFinite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** A source time in the past, allowing five minutes for a clock that runs ahead. */
export const validTime = (time: unknown, now: number): time is number =>
  isFinite(time) && time > 0 && time <= now + 5 * 60_000
