// Vite embeds the URL only. A checkout without generated assets keeps the
// incremental CPU path. Loading starts once, when the baked style is requested.
import { bakeImpostorAtlasInSteps } from './impostorBake'

const assets = import.meta.glob('./treeCards.generated/cards-v1-*.bin', {
  query: '?url&no-inline',
  import: 'default',
  eager: true,
}) as Record<string, string>

export async function readTreeCards(url: string, expected: string, bytes: number) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) })
  if (!response.ok) throw Error('Missing tree cards')
  const data = await response.arrayBuffer()
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  if (Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('') !== expected)
    throw Error('Tree card checksum mismatch')
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const raw = new Uint8ClampedArray(bytes)
  let offset = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      raw.set(value, offset)
      offset += value.length
    }
  } finally {
    reader.releaseLock()
  }
  if (offset !== bytes) throw Error('Incomplete tree cards')
  return raw
}

export function loadTreeCards() {
  const entries = Object.entries(assets)
  const file = entries.length === 1 ? entries[0] : undefined
  const hash = file?.[0].match(/cards-v1-([0-9a-f]{64})\.bin$/)?.[1]
  const load = file && hash ? (bytes: number) => readTreeCards(file[1], hash, bytes) : undefined
  return bakeImpostorAtlasInSteps(() => new Promise((resolve) => setTimeout(resolve, 0)), undefined, load)
}
