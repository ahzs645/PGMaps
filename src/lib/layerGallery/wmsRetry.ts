/**
 * Reads a WMS answer again when the service answers with an error rather than what was asked. DataBC serves some
 * layers from only some of its servers: the water rights licences answer `LayerNotDefined` on about one request in
 * six (7 December 2026) and the picture on the next try. A layer that lists `retries` is read this way for its tiles,
 * legend and identify; every other layer is read once, as before. DOM and network free (`fetch` passed in).
 */

/** Tiles of a layer that lists `retries` are asked for through this protocol, registered by the gallery's map layers. */
export const WMS_RETRY_PROTOCOL = 'pgmaps-wms-retry'

/** Most retries a layer may list; past this a tile that fails is a service that is down, not one server short. */
export const WMS_MAX_RETRIES = 4

/** The wait before the n-th retry grows by this much each time, so a burst of failures does not hammer the service. */
export const WMS_RETRY_STEP_MS = 150

const HTTPS = 'https://'

/** The tile template through the retry protocol, with its retries: `pgmaps-wms-retry://3/openmaps.gov.bc.ca/…`. */
export function retryTileUrl(url: string, retries: number): string {
  if (!url.startsWith(HTTPS)) throw Error(`A retried WMS read must be https: ${url}`)
  return `${WMS_RETRY_PROTOCOL}://${clampRetries(retries)}/${url.slice(HTTPS.length)}`
}

/** The https address a retry-protocol tile reads, and its retries. */
export function tileUrlOfRetry(url: string): { url: string; retries: number } {
  const match = new RegExp(`^${WMS_RETRY_PROTOCOL}://(\\d+)/(.+)$`).exec(url)
  if (!match) throw Error(`Not a retried WMS tile: ${url}`)
  return { url: HTTPS + match[2], retries: clampRetries(Number(match[1])) }
}

const clampRetries = (retries: number) => Math.max(0, Math.min(WMS_MAX_RETRIES, Math.floor(retries)))

/** What a read expects back: a GetMap a picture, a legend or identify JSON. An error answers XML, with status 200. */
export type WmsAnswer = 'image' | 'json'

export function answersAsAsked(response: Pick<Response, 'ok' | 'headers'>, expect: WmsAnswer): boolean {
  if (!response.ok) return false
  const type = response.headers.get('content-type') ?? ''
  return expect === 'image' ? type.startsWith('image/') : type.includes('json')
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(signal.reason)
      },
      { once: true },
    )
  })

/**
 * Reads `url`, and again up to `retries` times while the answer is not what was asked. Returns the last answer, so
 * a caller that reads an error answer once reads it the same way after its retries. An aborted read is never retried.
 */
export async function readWmsWithRetries(
  fetcher: (url: string, init?: { signal?: AbortSignal }) => Promise<Response>,
  url: string,
  { retries, expect, signal }: { retries: number; expect: WmsAnswer; signal?: AbortSignal },
): Promise<Response> {
  const tries = 1 + clampRetries(retries)
  let response: Response | undefined
  for (let attempt = 0; attempt < tries; attempt++) {
    if (attempt > 0) await wait(WMS_RETRY_STEP_MS * attempt, signal)
    try {
      response = await fetcher(url, { signal })
    } catch (error) {
      if (signal?.aborted || attempt === tries - 1) throw error
      continue
    }
    if (answersAsAsked(response, expect) || attempt === tries - 1) return response
  }
  return response!
}
