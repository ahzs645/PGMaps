/* global fetch, Request, Response, URL, caches, AbortSignal, console */
// When the UNBC Library's study rooms are free, for the campus map. LibCal shows this to anyone but does
// not let another website's page read it. This passes on that one answer and nothing else: a caller
// cannot choose what is asked, and nothing about a booking or a person is in it.
import { readTimes, timesRequest } from '../../src/pages/dev-indoor-maps/libraryFeed.ts'
import listed from '../../src/pages/dev-indoor-maps/study-rooms.json' with { type: 'json' }

/** Everyone who looks within five minutes shares one request to the library. */
export const FRESH = 300
export const origins = ['https://pgmaps.ahmadjalil.com']

/** Asks the library once. The answer keeps the free times and drops the rest. */
export async function askLibrary(ask = fetch, at = new Date()) {
  const { url, from, to, headers, ...request } = timesRequest(at)
  const answer = await ask(url, {
    ...request,
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
    headers: { ...headers, 'User-Agent': 'campus-map/1.0' },
  })
  if (!answer.ok) throw Error('The library answered ' + answer.status)
  const ids = listed.rooms.map(({ id }) => id)
  return { read: at.toISOString(), from, to, rooms: readTimes(await answer.json(), ids) }
}

const reply = (status, body, origin, headers = {}) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Origin',
      ...(origins.includes(origin) && { 'Access-Control-Allow-Origin': origin }),
      ...headers,
    },
  })

export default {
  async fetch(request, _env, context) {
    const origin = request.headers.get('Origin') ?? ''
    if (new URL(request.url).pathname !== '/study-rooms') return reply(404, { error: 'Not found' }, origin)
    if (request.method !== 'GET') return reply(405, { error: 'Read only' }, origin, { Allow: 'GET' })
    if (!origins.includes(origin)) return reply(403, { error: 'Not for this site' }, origin)
    const kept = new Request('https://library.invalid/study-rooms')
    const found = await caches.default.match(kept)
    if (found) return reply(200, await found.json(), origin, { 'Cache-Control': 'no-store' })
    try {
      const times = await askLibrary()
      const saved = reply(200, times, '', { 'Cache-Control': 'public, max-age=' + FRESH })
      context.waitUntil(caches.default.put(kept, saved))
      return reply(200, times, origin, { 'Cache-Control': 'no-store' })
    } catch (error) {
      console.error('Library times failed: ' + (error instanceof Error ? error.message : error))
      return reply(502, { error: 'The library did not answer' }, origin, { 'Cache-Control': 'no-store' })
    }
  },
}
