/** B.C.'s active wildfires counted round a place, from the BC Wildfire Service's public points. */
import { haversineKm } from '@/lib/geo'
import { object } from '@/lib/jsonGuards'
import { pgDay } from '@/lib/pgTime'
import type { FetchFn } from '@/lib/state/services'
import { feedFeatures, feedJson, isFinite } from './feedJson'
import { activeFiresUrl } from './services'

export async function firesAround(
  fetch: FetchFn,
  signal: AbortSignal,
  now: number,
  { lat, lng, km }: { lat: number; lng: number; km: number },
) {
  const { data, modified } = await feedJson(
    fetch,
    signal,
    activeFiresUrl({
      where: "FIRE_STATUS <> 'Out' AND FIRE_TYPE = 'Fire'",
      outFields: 'FIRE_NUMBER,FIRE_STATUS,FIRE_YEAR,FIRE_TYPE',
    }),
  )
  const metadata = data.properties ? object(data.properties, 'Fire metadata') : {}
  if (data.exceededTransferLimit || metadata.exceededTransferLimit)
    throw Error('The wildfire service truncated its list.')
  let nearby = 0
  let located = 0
  const thisYear = Number(pgDay(now).slice(0, 4))
  let priorYears = 0
  const seen = new Set<string>()
  for (const record of feedFeatures(data)) {
    const {
      FIRE_NUMBER: id,
      FIRE_STATUS: status,
      FIRE_YEAR: year,
      FIRE_TYPE: type,
    } = object(record.properties, 'Fire status')
    if (status === 'Out' || (typeof type === 'string' && type !== 'Fire')) continue
    if (
      type !== 'Fire' ||
      typeof status !== 'string' ||
      !status ||
      typeof id !== 'string' ||
      !id ||
      !isFinite(year) ||
      !Number.isInteger(year) ||
      year < 1900 ||
      year > thisYear
    )
      throw Error('Incomplete wildfire records.')
    // A fire can remain active in January. BCWS can reuse its number in a later fire year.
    const key = year + '-' + id
    if (seen.has(key)) continue
    seen.add(key)
    if (year < thisYear) priorYears++
    if (!record.geometry) continue
    const { coordinates, type: geometry } = object(record.geometry, 'Fire location')
    if (geometry !== 'Point' || !Array.isArray(coordinates)) continue
    const [x, y] = coordinates
    if (!isFinite(y) || !isFinite(x) || Math.abs(y) > 90 || Math.abs(x) > 180) continue
    located++
    if (haversineKm(lat, lng, y, x) <= km) nearby++
  }
  return { kind: 'fires' as const, nearby, province: seen.size, priorYears, partial: located < seen.size, modified }
}
