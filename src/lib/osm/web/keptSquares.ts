/** The squares this browser has, in Cache Storage. They stay until the person clears them in Settings. */
const CACHE = 'pgmaps-osm-v1'
const MAX_KEPT = 400

/** Told apart from what an older version kept, which had less in it. */
const address = (key: string) => `${self.location.origin}/__osm/2/${key}`

const store = () => caches.open(CACHE).catch(() => null)

export async function keptSquare(key: string): Promise<unknown> {
  const kept = await (await store())?.match(address(key)).catch(() => undefined)
  return kept ? (kept.json() as Promise<unknown>) : undefined
}

export async function keepSquares(squares: Record<string, unknown>): Promise<void> {
  const cache = await store()
  if (!cache) return
  for (const [key, data] of Object.entries(squares)) await cache.put(address(key), new Response(JSON.stringify(data)))
  const kept = await cache.keys()
  // The oldest come first.
  await Promise.all(kept.slice(0, Math.max(0, kept.length - MAX_KEPT)).map((old) => cache.delete(old)))
}
