/** Earthquakes near a place over the past days, from the USGS catalogue. */
import { object } from '@/lib/jsonGuards'
import type { FetchFn } from '@/lib/state/services'
import { feedFeatures, feedJson, isFinite, validTime } from './feedJson'
import { USGS_CATALOGUE_URL, USGS_EARTHQUAKES } from './services'

export type Earthquake = { at: number; place: string | null; url: string | null }

/** Link only when the provider's event page and the GeoJSON feature ID agree. */
function eventPage(id: unknown, url: unknown) {
  if (typeof id !== 'string' || !/^[a-z0-9_-]{1,64}$/i.test(id)) return null
  const canonical = `${USGS_EARTHQUAKES}/earthquakes/eventpage/${id}`
  return url === canonical ? canonical : null
}

export async function earthquakesAround(
  fetch: FetchFn,
  signal: AbortSignal,
  end: number,
  { lat, lng, km, days }: { lat: number; lng: number; km: number; days: number },
) {
  const start = end - days * 86_400_000
  const limit = 1000
  const query = new URLSearchParams({
    format: 'geojson',
    eventtype: 'earthquake',
    latitude: String(lat),
    longitude: String(lng),
    maxradiuskm: String(km),
    starttime: new Date(start).toISOString(),
    endtime: new Date(end).toISOString(),
    limit: String(limit),
    orderby: 'magnitude',
  })
  const { data, modified } = await feedJson(fetch, signal, `${USGS_CATALOGUE_URL}/query?${query}`)
  const metadata = data.metadata ? object(data.metadata, 'USGS catalogue metadata') : {}
  if (metadata.status !== undefined && metadata.status !== 200) throw Error('USGS rejected the catalogue request.')
  if (metadata.generated !== undefined && (!validTime(metadata.generated, end) || metadata.generated < start))
    throw Error('The USGS response does not cover this period.')
  const events = feedFeatures(data)
  let largest: number | null = null
  let largestEvent: Earthquake | null = null
  for (const record of events) {
    const { mag, time, place, url } = object(record.properties, 'Earthquake')
    if (!isFinite(time) || time < start || time > end)
      throw Error('The earthquake catalogue returned an unexpected date.')
    // USGS origin time is in milliseconds. The event's update and the
    // catalogue's generation time can both be much later than the earthquake.
    if (!isFinite(mag)) continue
    if (largest === null || mag > largest || (mag === largest && largestEvent && time > largestEvent.at)) {
      largest = mag
      largestEvent = {
        at: time,
        place: typeof place === 'string' ? place.trim() || null : null,
        url: eventPage(record.id, url),
      }
    }
  }
  return {
    kind: 'quakes' as const,
    count: events.length,
    largest,
    largestEvent,
    start,
    end,
    partial: events.length >= limit,
    generated: validTime(metadata.generated, end) ? metadata.generated : null,
    modified,
  }
}
