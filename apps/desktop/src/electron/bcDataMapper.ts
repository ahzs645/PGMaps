/** The app can request a named, read-only query. URLs and field lists stay in BCDataMapper. */
import type { createBcDataFiles } from './bcDataFiles.ts'
import { BC_DATA_MAPPER_ORIGIN } from '../../../../src/lib/desktop/contract.ts'

type ReadPower = (
  key: string,
  options: { signal: AbortSignal },
) => Promise<{ type: 'FeatureCollection'; features: unknown[] }>

export function createBcDataMapperHandler(
  origin: string,
  read: ReadPower,
  powerSources: readonly string[],
  files?: ReturnType<typeof createBcDataFiles>,
) {
  return async (request: Request) => {
    // Chromium can omit Origin on custom protocols. Its Request.referrer is then the
    // browser-supplied referring page. Always reject a conflicting explicit Origin.
    const sender = request.headers.get('origin')
    if (sender === null ? !request.referrer.startsWith(origin + '/') : sender !== origin)
      return new Response(null, { status: 403 })
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Cache-Control': 'no-store',
      'Content-Type': 'application/geo+json',
      'X-Content-Type-Options': 'nosniff',
    }
    if (request.method !== 'GET') return new Response(null, { status: 405, headers })
    if (files && request.url.startsWith(BC_DATA_MAPPER_ORIGIN + '/data/'))
      return files.handle(request, new Headers(headers))
    const key = powerSources.find((id) => request.url === BC_DATA_MAPPER_ORIGIN + '/power/' + id)
    if (!key) return new Response(null, { status: 404, headers })
    try {
      if (files && !files.enabled) throw Error('Saved mode')
      const data = await read(key, { signal: AbortSignal.any([request.signal, AbortSignal.timeout(20000)]) })
      files?.record('bc-power/' + key, 'live')
      return new Response(JSON.stringify(data), { headers })
    } catch {
      files?.record('bc-power/' + key, 'live unavailable')
      return new Response(null, { status: 502, headers })
    }
  }
}
