import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { MAX_MINI_APP_BYTES, miniAppUrl, readMiniApp, type MiniMapView } from '@/lib/mapApps/miniApp'
import { parseMiniMapIndex } from '@/lib/mapApps/miniMapIndex'
import { formatBytes } from '@/lib/format'
import { db, removeMap, saveMap } from '../library'
import { toolRuntime } from '@/lib/state/runtime'
import { Fetch, type FetchFn } from '@/lib/state/services'
import { lookupTerrain, type TerrainRequest, type TerrainEstimate } from '@/lib/mapApps/trailTerrain'
import { openTiles } from '../tiles'

export const terrainAtom = toolRuntime
  .fn((request: TerrainRequest & { onEstimate(value: TerrainEstimate): void }) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const estimate = yield* Effect.tryPromise({
        try: (signal) =>
          lookupTerrain(
            request,
            async (url) => {
              const response = await fetch(url, {
                signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
                credentials: 'omit',
                referrerPolicy: 'no-referrer',
                redirect: 'error',
              })
              if (!response.ok) throw Error('Elevation unavailable.')
              return response.json()
            },
            signal,
          ),
        catch: () => Error('Elevation unavailable.'),
      })
      request.onEstimate(estimate)
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('mini-maps:terrain'))

type Request = { file: File } | { url: string } | { key: number; view?: MiniMapView }

export const removeAtom = toolRuntime
  .fn((key: number) =>
    Effect.tryPromise({ try: () => removeMap(key), catch: () => Error('Could not remove this copy. Try again.') }),
  )
  .pipe(Atom.keepAlive)

async function download(raw: string, fetch: FetchFn, signal: AbortSignal) {
  const url = miniAppUrl(raw, import.meta.env.DEV)
  const message =
    'Could not download this map. Use a direct link that allows browser access, or download the ZIP and choose it here.'
  const response = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    redirect: 'error',
    signal,
  }).catch(() => {
    throw Error(message)
  })
  if (!response.ok || !response.body) throw Error(message)
  const reader = response.body.getReader()
  const limit = `This file exceeds the ${formatBytes(MAX_MINI_APP_BYTES, { digits: 0 })} limit.`
  const chunks: BlobPart[] = []
  let size = 0
  try {
    if (Number(response.headers.get('content-length')) > MAX_MINI_APP_BYTES) throw Error(limit)
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_MINI_APP_BYTES) throw Error(limit)
      chunks.push(value)
    }
    return new Blob(chunks, { type: 'application/zip' })
  } finally {
    await reader.cancel().catch(() => {})
  }
}

async function open(request: Request, fetch: FetchFn, signal: AbortSignal) {
  const zip =
    'file' in request
      ? request.file
      : 'url' in request
        ? await download(request.url, fetch, signal)
        : await db.archives.get(request.key)
  if (!zip) throw Error('This copy is missing. Open the ZIP or link again.')
  const { manifest, offset, length, index, hiking } = await readMiniApp({
    size: zip.size,
    read: async (start, count) => {
      signal.throwIfAborted()
      return new Uint8Array(await zip.slice(start, start + count).arrayBuffer())
    },
  })
  const tiles = await openTiles(zip.slice(offset, offset + length))
  signal.throwIfAborted()
  let key = 'key' in request ? request.key : undefined
  if (!('key' in request)) {
    try {
      key = await saveMap(manifest, zip, signal)
    } catch {
      signal.throwIfAborted()
    }
  }
  return {
    manifest,
    zip,
    tiles,
    saved: key !== undefined,
    key,
    index,
    hiking,
    view: 'key' in request ? request.view : undefined,
  }
}

export type OpenedMap = Awaited<ReturnType<typeof open>>

export const openAtom = toolRuntime
  .fn((request: Request) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const result = yield* Effect.tryPromise({
        try: (signal) => open(request, fetch, signal),
        catch: (error) => error,
      })
      return result
    }),
  )
  .pipe(Atom.keepAlive)

// The map can draw directly from tiles. Decode the separate index only if
// search or the table opens, and share the same parsed rows between both.
export const indexAtom = toolRuntime
  .fn(({ zip, index, manifest }: OpenedMap) =>
    Effect.tryPromise({
      try: async (signal) => {
        if (!index) return []
        const text = await zip.slice(index.offset, index.offset + index.length).text()
        signal.throwIfAborted()
        return parseMiniMapIndex(text, manifest)
      },
      catch: (error) => error,
    }),
  )
  .pipe(Atom.keepAlive)
