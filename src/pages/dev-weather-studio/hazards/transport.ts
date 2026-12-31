import { features, timestamp, type Props, type Shape } from './records'

/** Independent timeouts let an unavailable national service hand off to a regional provider. */
export async function request(url: string, signal: AbortSignal, timeout = 20_000) {
  signal.throwIfAborted()
  const controller = new AbortController()
  const stop = () => controller.abort()
  const timer = setTimeout(stop, timeout)
  signal.addEventListener('abort', stop, { once: true })
  try {
    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return { body: await response.text(), modified: timestamp(response.headers.get('last-modified')) }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
  }
}

export async function readJson(url: string, signal: AbortSignal, timeout?: number) {
  const { body, modified } = await request(url, signal, timeout)
  const json = JSON.parse(body) as Props
  if (!json || typeof json !== 'object' || json.error) throw new Error('Invalid source')
  return { json, modified }
}

/** Both ArcGIS REST servers and hosted feature services support GeoJSON. On the
 * latter, the transfer-limit flag is nested in the collection's properties. */
export async function arcFeatures(layer: string, signal: AbortSignal, filters: Record<string, string> = {}) {
  const query = new URLSearchParams({ f: 'geojson', where: '1=1', outFields: '*', outSR: '4326', ...filters })
  const items: GeoJSON.Feature<Shape, Props>[] = []
  let modified: number | undefined
  let partial = false
  // Bound a bad pagination response or an exceptional fire day. The sidebar flags any truncation.
  for (let page = 0; page < 12; page++) {
    const result = await readJson(`${layer}/query?${query}`, signal)
    const data = result.json
    modified ??= result.modified
    const batch = features(data)
    items.push(...batch)
    partial = Boolean(data.exceededTransferLimit || (data.properties as Props)?.exceededTransferLimit)
    if (!partial || !batch.length) break
    query.set('resultOffset', String((Number(query.get('resultOffset')) || 0) + (data.features as unknown[]).length))
  }
  return { items, modified, partial }
}
