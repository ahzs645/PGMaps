import { itemsFromGpx, type ReadItems } from '@/lib/library/files'
import { MAX_LIST_ITEMS, MAX_VERTICES, asRecord, normaliseContent, type LibraryItemInput } from '@/lib/library/model'

const HIKING = 'hiking.princegeorge.tech'
const LIMIT = 6 * 1024 * 1024

export type TrailAddress = { url: string; name: string; article: boolean }

/** Only for a user-pasted address. Incoming app links cannot cause a download. */
export function trailAddress(value: string): TrailAddress | null {
  const text = value.trim()
  if (!/^https:\/\//i.test(text) || /[\s\\]/.test(text) || text.length > 8192) return null
  try {
    const url = new URL(text)
    if (url.username || url.password || url.port || url.hash || !/^(?:[\w-]+\.)+[a-z]{2,}$/i.test(url.hostname))
      return null
    if (/\.(local|localhost|internal)$/i.test(url.hostname)) return null
    const article = url.hostname === HIKING && /^\/[a-z0-9-]+\/?$/i.test(url.pathname) && !/\.gpx$/i.test(url.pathname)
    if (article && !url.pathname.endsWith('/')) url.pathname += '/'
    const name = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() ?? '')
    if (!article && !/^[^/\\?#]+\.gpx$/i.test(name)) return null
    const title = name
      .split('-')
      .map((word) => (word === 'bc' ? 'BC' : word.charAt(0).toUpperCase() + word.slice(1)))
      .join(' ')
    return { url: url.href, name: article ? title + '.gpx' : name, article }
  } catch {
    return null
  }
}

/** Waymark exposes the map behind its GPX export as inline GeoJSON. Read data only.
 * Keep recorded heights and separate tracks. Never execute scripts or fetch embedded resources. */
export function articleTracks(html: string, url: string): ReadItems {
  const source = { name: 'Hiking Prince George', attribution: '© T&T Adventures', url: url.split('?')[0] }
  const items: LibraryItemInput[] = []
  let skipped = 0
  for (const match of html.matchAll(/waymark_viewer\.load_json\((\{[^\r\n]*\})\);/g)) {
    let collection
    try {
      collection = asRecord(JSON.parse(match[1]))
    } catch {
      throw Error('The trail map could not be read. Download its GPX file and use the file picker.')
    }
    if (collection?.type !== 'FeatureCollection' || !Array.isArray(collection.features)) continue
    for (const value of collection.features) {
      const feature = asRecord(value)
      const geometry = asRecord(feature?.geometry)
      const properties = asRecord(feature?.properties)
      const title = typeof properties?.title === 'string' ? properties.title.trim() : ''
      const point = geometry?.type === 'Point'
      if (point && (!title || /^my photo\b/i.test(title))) continue
      if (!point && geometry?.type !== 'LineString') {
        skipped++
        continue
      }
      // A missing fix must not turn into an invented leg across a gap.
      const coordinates = geometry?.coordinates
      if (
        !point &&
        (!Array.isArray(coordinates) ||
          coordinates.length > MAX_VERTICES ||
          coordinates.some(
            (p) =>
              !Array.isArray(p) ||
              !Number.isFinite(p[0]) ||
              !Number.isFinite(p[1]) ||
              Math.abs(p[0]) > 180 ||
              Math.abs(p[1]) > 90 ||
              (p[0] === 0 && p[1] === 0),
          ))
      ) {
        skipped++
        continue
      }
      const item = normaliseContent({
        kind: point ? 'waypoint' : 'track',
        geometry,
        title: title.replace(/([a-z])([A-Z])/g, '$1 $2') || 'Hiking trail',
        tags: point && /\b(view|lookout|viewpoint)\b/i.test(title) ? ['Viewpoint'] : ['Hiking'],
        source,
      })
      if (!item || items.length >= MAX_LIST_ITEMS) {
        skipped++
        continue
      }
      items.push(item)
    }
  }
  if (!items.some((item) => item.kind === 'track'))
    throw Error('No recorded trail found on that page. Try a direct GPX link or open a downloaded file.')
  return { items, skipped }
}

export async function downloadTrail(address: TrailAddress, fetcher: typeof fetch): Promise<ReadItems> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20000)
  const tooLarge = 'Choose a trail file up to 6 MB.'
  try {
    const response = await fetcher(address.url, { signal: controller.signal, credentials: 'omit', redirect: 'error' })
    if (!response.ok || response.redirected)
      throw Error('Could not download this trail. Use the direct HTTPS address or choose a downloaded file.')
    if (Number(response.headers.get('content-length')) > LIMIT) throw Error(tooLarge)
    const reader = response.body?.getReader()
    if (!reader) throw Error('The trail download was empty.')
    const decoder = new TextDecoder()
    let size = 0
    let text = ''
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > LIMIT) throw Error(tooLarge)
        text += decoder.decode(value, { stream: true })
      }
      text += decoder.decode()
    } finally {
      reader.releaseLock()
    }
    if (address.article) return articleTracks(text, address.url)
    const read = itemsFromGpx(text, new Date().toISOString(), { name: address.name })
    if (!read.items.length) throw Error('No waypoints, routes or tracks in that GPX file.')
    return read
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}
