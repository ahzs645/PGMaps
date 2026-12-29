import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import {
  forecastUrls,
  formatForecastTime,
  parseForecastProduct,
  readForecastMap,
  type ReadForecast,
} from '@/lib/avalancheCanada/forecast'
import { avalancheSnapshot, avalancheView } from '@/lib/offlinePacks/snapshots'

function bulletin(payload: unknown, now: Date) {
  const product = parseForecastProduct(payload)
  if (!product) return null
  const [summary] = avalancheView(avalancheSnapshot([payload], now), now, formatForecastTime)
  return { product, summary, until: Date.parse(product.validUntil ?? '') }
}
type Bulletin = NonNullable<ReturnType<typeof bulletin>>

/** Keep the provider's point lookup independent of adjacent regions. A hill can
 * be outside every polygon and the list still offers other areas. Products
 * come together in one request, never one fetch per region or tap. */
export async function hillForecast(place: { lng: number; lat: number }, get: ReadForecast) {
  const [point, map, products] = await Promise.allSettled([
    get(forecastUrls.point(place.lng, place.lat)),
    readForecastMap(get),
    get(forecastUrls.products),
  ])
  if (point.status === 'rejected' && products.status === 'rejected') throw point.reason
  const now = new Date()
  const local = point.status === 'fulfilled' ? bulletin(point.value, now) : undefined
  const regions = map.status === 'fulfilled' ? map.value.regions : undefined
  const rows = products.status === 'fulfilled' && Array.isArray(products.value) ? products.value : []
  const byArea = new Map<string, Bulletin>()
  // The metadata's highest danger applies only to that exact product revision.
  for (const row of rows) {
    const item = bulletin(row, now)
    if (!item?.product.id) continue
    const { areaId, id } = item.product
    const expected = regions?.get(areaId)?.productId
    if (!expected || expected === id) byArea.set(areaId, item)
  }
  if (local && !byArea.has(local.product.areaId)) byArea.set(local.product.areaId, local)
  const shape =
    map.status === 'fulfilled'
      ? {
          ...map.value.areas,
          features: map.value.areas.features.filter(
            ({ properties: { id, productId } }) => !!productId && productId === byArea.get(id)?.product.id,
          ),
        }
      : undefined
  const choices = Array.from(byArea, ([id, item]) => ({
    id,
    name: regions?.get(id)?.name || item.product.title || 'Forecast region',
  })).sort((a, b) => a.name.localeCompare(b.name))
  return {
    local,
    shape,
    byArea,
    choices,
    complete:
      point.status === 'fulfilled' &&
      map.status === 'fulfilled' &&
      products.status === 'fulfilled' &&
      Array.isArray(products.value),
  }
}
export type HillForecast = Awaited<ReturnType<typeof hillForecast>>

/** The source stays mounted when an issue expires. Only the layer filters
 * change, and each bulletin is checked against its own deadline. */
export function currentForecast(data: HillForecast | undefined, selected: string | null, now: number) {
  const item = selected ? data?.byArea.get(selected) : data?.local
  const current = item && item.until > now ? item : null
  const validIds =
    data?.shape?.features.flatMap(({ properties: { id } }) => ((data.byArea.get(id)?.until ?? 0) > now ? [id] : [])) ??
    []
  const region = current
    ? data?.shape?.features.find(
        (f) => f.properties.id === current.product.areaId && f.properties.productId === current.product.id,
      )?.properties
    : undefined
  const deadlines = Array.from(data?.byArea.values() ?? [], (entry) => entry.until).filter((t) => t > now)
  if (current) deadlines.push(current.until)
  const nextExpiry = deadlines.length ? Math.min(...deadlines) : undefined
  const note =
    item === undefined
      ? 'Forecast unavailable'
      : item === null
        ? 'No forecast covers this hill'
        : !current
          ? 'Forecast expired or undated'
          : (region ? region.danger + ' · ' : '') + current.summary.status
  return { current, region, validIds, nextExpiry, note }
}

/** Trails also contain non-interactive roads and woodland. Test a tap only
 * after the trail hit test and the planner have declined it. */
export function forecastAt(data: HillForecast | undefined, point: [number, number], validIds: readonly string[]) {
  return data?.shape?.features.find(
    ({ properties, geometry }) =>
      validIds.includes(properties.id) &&
      (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon') &&
      booleanPointInPolygon({ type: 'Point', coordinates: point }, geometry),
  )?.properties.id
}
