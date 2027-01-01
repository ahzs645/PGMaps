import type { Feature } from 'geojson'

export const FEATURE_PAGE_SIZE = 2000
/** Half a map pixel in geographic coordinates, shared with the query's 6-digit precision. */
export const featureResolution = (zoom: number) => Math.max(0.000001, 360 / (512 * 2 ** zoom) / 2)

type Page = {
  type?: string
  features?: Feature[]
  exceededTransferLimit?: boolean
  properties?: { exceededTransferLimit?: boolean }
  error?: { message?: string }
}

/** ArcGIS can put the continuation flag on the collection or its properties.
 * A short page can still be incomplete. Only advance by the count actually returned. */
export async function readFeaturePages({
  signal,
  request,
  publish,
  maxPages = Infinity,
  concurrency = 1,
  idField,
}: {
  signal: { aborted: boolean }
  request: (offset: number) => Promise<unknown>
  publish?: (features: Feature[]) => void
  maxPages?: number
  concurrency?: number
  idField?: string
}) {
  const features: Feature[] = []
  const ids = new Set<string>()
  const check = () => {
    if (signal.aborted) throw Error('Cancelled')
  }
  const read = async (offset: number) => {
    check()
    const data = (await request(offset)) as Page | null
    check()
    if (data?.error || !Array.isArray(data?.features) || (idField && data.type !== 'FeatureCollection'))
      throw Error(String(data?.error?.message ?? 'Invalid feature response'))
    const more =
      data.exceededTransferLimit ?? data.properties?.exceededTransferLimit ?? data.features.length === FEATURE_PAGE_SIZE
    if (more && !data.features.length) throw Error('Source returned an empty partial page')
    if (data.features.length > FEATURE_PAGE_SIZE) throw Error('Source exceeded the requested page size')
    return { features: data.features, more }
  }
  let page = 0
  let size = 0
  while (page < maxPages) {
    const count = size === FEATURE_PAGE_SIZE ? Math.min(concurrency, maxPages - page) : 1
    const pages = await Promise.all(
      Array.from({ length: count }, (_, i) => read(features.length + i * FEATURE_PAGE_SIZE)),
    )
    check()
    for (const batch of pages) {
      page++
      if (idField)
        for (const f of batch.features) {
          const id = f?.properties?.[idField] ?? f?.id
          if (id == null || ids.has(String(id))) throw Error('Overlapping or incomplete ArcGIS pages.')
          ids.add(String(id))
        }
      features.push(...batch.features)
      size = batch.features.length
      if (!batch.more) {
        publish?.([...features])
        return features
      }
      if (size < FEATURE_PAGE_SIZE) break
    }
    publish?.([...features])
  }
  throw Error('Too many features. Zoom in to see a smaller area.')
}
