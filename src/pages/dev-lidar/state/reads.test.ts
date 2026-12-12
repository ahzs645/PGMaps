import { readFileSync } from 'node:fs'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import { AsyncResult } from 'effect/reactivity'
import { afterEach, describe, expect, it } from 'vitest'
import { settled, testRegistry } from '@/lib/state/testing'
import { inventoryReadAtom, summaryReadAtom } from './products'
import { shownRead } from '@/lib/state/results'
import { limitedRead } from './reads'

const disposers: (() => void)[] = []
afterEach(() => disposers.splice(0).forEach((d) => d()))

/** A fetch that records each call's URL and signal and answers with `answer`. */
function recordingFetch(answer: (url: string, signal: AbortSignal) => Promise<unknown>) {
  const calls: { url: string; signal: AbortSignal }[] = []
  const fetch = (url: string, init?: RequestInit) => {
    calls.push({ url, signal: init!.signal! })
    return answer(url, init!.signal!)
  }
  return { calls, fetch }
}
const never = (_: string, signal: AbortSignal) =>
  new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
const html = () => Promise.resolve({ ok: true, status: 200, headers: new Headers({ 'content-type': 'text/html' }) })

describe('LiDAR product reads', () => {
  it('reads once per request, and a retry is a new read', async () => {
    const { calls, fetch } = recordingFetch(html)
    const registry = testRegistry({ fetch })
    disposers.push(() => registry.dispose())
    const request = { url: 'https://example.test/summary.json', missing: 'No summary here.', attempt: 0 }
    const first = shownRead(await settled(registry, summaryReadAtom(request)))
    expect(first).toEqual({ data: null, error: 'Error: No summary here.' })
    expect(shownRead(await settled(registry, summaryReadAtom({ ...request })))).toEqual(first)
    expect(calls).toHaveLength(1)
    await settled(registry, summaryReadAtom({ ...request, attempt: 1 }))
    expect(calls).toHaveLength(2)
  })

  it('validates the regional inventory grids and preserves the base run if the grids are unavailable', async () => {
    const base = JSON.parse(readFileSync(new URL('../inventory/inventory.generated.json', import.meta.url), 'utf8'))
    const extras = { regionalSource: base.source_sha256, crowns: 'crowns', refined: 'refined', structure: 'structure' }
    let unavailable = false
    const { fetch, calls } = recordingFetch(async (url) => {
      if (url === 'inventory') return Response.json(base)
      if (unavailable) return new Response(null, { status: 404 })
      return new Response(new Uint8Array(readFileSync(new URL('../regional/data/' + url + '.grid', import.meta.url))))
    })
    const registry = testRegistry({ fetch })
    disposers.push(() => registry.dispose())
    const read = async (attempt: number) =>
      shownRead(await settled(registry, inventoryReadAtom({ url: 'inventory', extras, attempt })))
    const full = await read(0)
    expect(full.error).toBe('')
    expect(full.data?.warning).toBe('')
    expect(full.data?.methods).toHaveLength(13)
    expect(full.data?.crowns.features).toHaveLength(3924)
    expect(full.data?.crowns.features.every((t) => t.properties.structure)).toBe(true)
    unavailable = true
    const partial = await read(1)
    expect(partial.data?.methods).toHaveLength(7)
    expect(partial.data?.warning).toContain('original inventory')
    expect(calls.filter((c) => c.url === 'refined')).toHaveLength(1)
  })

  it('starts nothing until a request is read', () => {
    const { calls, fetch } = recordingFetch(html)
    const registry = testRegistry({ fetch })
    disposers.push(() => registry.dispose())
    summaryReadAtom({ url: 'https://example.test/summary.json', missing: '', attempt: 0 })
    expect(calls).toHaveLength(0)
  })

  it('aborts a read nobody reads any more', async () => {
    const { calls, fetch } = recordingFetch(never)
    const registry = testRegistry({ fetch })
    disposers.push(() => registry.dispose())
    const atom = inventoryReadAtom({ url: 'https://example.test/inventory.json', attempt: 0 })
    const release = registry.mount(atom)
    await new Promise((r) => setTimeout(r, 0))
    expect(calls).toHaveLength(1)
    expect(calls[0].signal.aborted).toBe(false)
    expect(AsyncResult.isWaiting(registry.get(atom)) || AsyncResult.isInitial(registry.get(atom))).toBe(true)
    release()
    await new Promise((r) => setTimeout(r, 10))
    expect(calls[0].signal.aborted).toBe(true)
  })

  it('aborts the registry’s reads when it is disposed', async () => {
    const { calls, fetch } = recordingFetch(never)
    const registry = testRegistry({ fetch })
    registry.mount(inventoryReadAtom({ url: 'https://example.test/inventory.json', attempt: 0 }))
    await new Promise((r) => setTimeout(r, 0))
    registry.dispose()
    expect(calls[0].signal.aborted).toBe(true)
  })

  it('reports a timed-out read in the tool’s words, or the abort as before', async () => {
    const hang = (signal: AbortSignal) =>
      new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(Error('aborted'))))
    const worded = await Effect.runPromiseExit(limitedRead(hang, { timeoutMs: 5, timedOut: 'Too slow.' }))
    expect(Exit.isFailure(worded) && JSON.stringify(worded.cause)).toContain('Too slow.')
    const plain = await Effect.runPromiseExit(limitedRead(hang, { timeoutMs: 5 }))
    expect(Exit.isFailure(plain) && JSON.stringify(plain.cause)).toContain('Error: aborted')
  })
})
