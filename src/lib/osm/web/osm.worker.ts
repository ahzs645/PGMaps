/// <reference lib="webworker" />
/**
 * Reads one square of OpenStreetMap at a time: from this browser, where a trip's zip or an earlier visit left it, or,
 * only when somebody asked for it, from the server. The answer for a city is megabytes, so it is read here and not on
 * the page.
 */
import { questionFor, readSquare } from '../ask'
import { serverOf, squareKey, type SquareAt } from '../squares'
import { keepSquares, keptSquare } from './keptSquares'

const WAIT_MS = 60_000

/** One question at a time from this browser, whichever map or tab asks. */
const inTurn = <T>(ask: () => Promise<T>): Promise<T> =>
  'locks' in navigator ? (navigator.locks.request('pgmaps-overpass', ask) as Promise<T>) : ask()

async function ask(at: SquareAt): Promise<unknown> {
  const response = await fetch(serverOf(at), {
    method: 'POST',
    body: new URLSearchParams({ data: questionFor(at) }),
    signal: AbortSignal.timeout(WAIT_MS),
    credentials: 'omit',
  })
  if (!response.ok) throw Error(`The map service answered ${response.status}.`)
  return readSquare(at, await response.json())
}

/** `missing`: it is not in this browser, and nobody asked to fetch it. */
export type SquareAnswer = { key: string } & ({ data: unknown } | { missing: true } | { error: string })

async function read({ fetch: allowed, ...at }: SquareAt & { fetch: boolean }): Promise<SquareAnswer> {
  const key = squareKey(at)
  try {
    const kept = await keptSquare(key)
    if (kept !== undefined) return { key, data: kept }
    if (!allowed) return { key, missing: true }
    const data = await inTurn(() => ask(at))
    // A full disk is no reason to show nothing.
    await keepSquares({ [key]: data }).catch(() => {})
    return { key, data }
  } catch (error) {
    return { key, error: error instanceof Error ? error.message : String(error) }
  }
}

self.onmessage = async ({ data }: MessageEvent<SquareAt & { fetch: boolean }>) => self.postMessage(await read(data))
