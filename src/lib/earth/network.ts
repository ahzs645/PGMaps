import { readArchive } from './archive'
import { indexDocument } from './document'

export function networkUrl(href: string) {
  try {
    const url = new URL(href)
    if (url.protocol === 'https:' && !url.username && !url.password) return url
  } catch {
    /* Relative URLs can only resolve in the archive. */
  }
}

// Called only by an explicit per-link action. No credentials, location templates,
// redirects or recursive remote requests. Stop before buffering a large response.
export async function fetchLink(href: string, signal: AbortSignal) {
  const url = networkUrl(href)
  if (!url) throw Error('Choose an HTTPS link without embedded credentials.')
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  })
  if (!response.ok || !response.body) throw Error(`Link returned ${response.status}.`)
  const stream = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  for (;;) {
    const { done, value } = await stream.read()
    if (done) break
    length += value.length
    if (length > 8 * 1024 * 1024) {
      await stream.cancel()
      throw Error('Remote KML or KMZ exceeds 8 MiB.')
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(length)
  let i = 0
  for (const chunk of chunks) {
    bytes.set(chunk, i)
    i += chunk.length
  }
  const archive = await readArchive(url.pathname.split('/').at(-1) || 'linked.kml', bytes)
  indexDocument(archive, { inView: () => false })
  return archive
}
