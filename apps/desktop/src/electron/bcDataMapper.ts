/** The app can request a named, read-only query. URLs and field lists stay in BCDataMapper. */
import { powerSources, readPowerSource } from '../../../../vendor/bcdatamapper/datascrapers/bc/power/sources.mjs'
import { BC_DATA_MAPPER_ORIGIN } from '../../../../src/lib/desktop/contract.ts'

export function createBcDataMapperHandler(origin: string, read = readPowerSource) {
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
    const key = powerSources.find((id) => request.url === BC_DATA_MAPPER_ORIGIN + '/power/' + id)
    if (!key) return new Response(null, { status: 404, headers })
    try {
      const data = await read(key, { signal: request.signal })
      return new Response(JSON.stringify(data), { headers })
    } catch {
      return new Response(null, { status: 502, headers })
    }
  }
}
