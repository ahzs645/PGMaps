import type { GroundReads } from './ground'

const TIMEOUT_MS = 30_000

interface Answer {
  ok: boolean
  status: number
  arrayBuffer(): Promise<ArrayBuffer>
  json(): Promise<unknown>
}
type Load = (url: string, init: { headers?: Record<string, string>; signal: AbortSignal }) => Promise<Answer>

/** The network half of the ground reader. `load` must answer once the headers are in: these files
 * are many gigabytes, and a server that ignored the byte range would send all of one. */
export function groundReads(load: Load, timeout = TIMEOUT_MS): GroundReads {
  async function ask<T>(url: string, signal: AbortSignal, range: string | null, body: (answer: Answer) => Promise<T>) {
    if (signal.aborted) throw Error('Cancelled')
    const stop = new AbortController()
    const cancel = () => stop.abort()
    signal.addEventListener('abort', cancel)
    const timer = setTimeout(cancel, timeout)
    try {
      const answer = await load(url, { ...(range ? { headers: { Range: range } } : {}), signal: stop.signal })
      if (range ? answer.status !== 206 : !answer.ok) throw Error('Status ' + answer.status)
      return await body(answer)
    } catch {
      throw Error(
        signal.aborted ? 'Cancelled' : 'Could not read the ground from NRCan. Check the connection and try again.',
      )
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      // Ends a body nobody will read; after a finished read this does nothing.
      stop.abort()
    }
  }
  return {
    range: (url, start, length, signal) =>
      ask(
        url,
        signal,
        'bytes=' + start + '-' + (start + length - 1),
        async (a) => new Uint8Array(await a.arrayBuffer()),
      ),
    json: (url, signal) => ask(url, signal, null, (a) => a.json()),
  }
}
