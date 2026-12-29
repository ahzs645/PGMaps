import { forecastUrl, readForecast } from '../../mapApps/localWeather'
import { nearestSegment } from '../../routeTools/edit'
import type { LngLat } from '../../routeTools/geometry'
import { clock } from '../hikeTrip'

const fireUrl =
  'https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/BCWS_ActiveFires_PublicView/FeatureServer/0/query?where=FIRE_STATUS+%3C%3E+%27Out%27&outFields=*&outSR=4326&f=geojson'
async function get(url: string, signal: AbortSignal) {
  const r = await fetch(url, { signal, cache: 'no-store' })
  if (!r.ok) throw Error()
  return r.json()
}
async function fires(points: LngLat[], signal: AbortSignal) {
  const data = await get(fireUrl, signal)
  if (!Array.isArray(data.features) || data.exceededTransferLimit || data.properties?.exceededTransferLimit)
    throw Error()
  const found: string[] = []
  for (const f of data.features) {
    const point = f.geometry?.coordinates
    if (
      f.geometry?.type !== 'Point' ||
      !Array.isArray(point) ||
      !point.slice(0, 2).every(Number.isFinite) ||
      point.length < 2
    )
      throw Error()
    const d = nearestSegment(points, [point[0], point[1]])!.metres
    if (d <= 25000)
      found.push(
        'Fire ' + f.properties.FIRE_NUMBER + ' · ' + (d / 1000).toFixed(1) + ' km · ' + f.properties.FIRE_STATUS,
      )
  }
  return (
    'BCWS fire points within 25 km · ' +
    found.length +
    ' reported\n' +
    found.join('\n') +
    '\nCheck perimeters, smoke, bans and evacuations separately.'
  )
}
async function parks(area: string, signal: AbortSignal) {
  const term = area.replace(/ (provincial park|park)$/i, '').trim()
  if (!term) return 'BC Parks · enter a park name to check advisories.'
  const data = await get(
    'https://bcparks.api.gov.bc.ca/api/public-advisories?_activeAdvisorySort=1&queryText=' +
      encodeURIComponent(term) +
      '&_searchType=all&pagination%5Blimit%5D=25&pagination%5Bstart%5D=0',
    signal,
  )
  if (!Array.isArray(data.data) || typeof data.meta?.pagination?.total !== 'number') throw Error()
  return [
    'BC Parks · ' + data.meta.pagination.total + ' matches for “' + term + '”',
    ...data.data.map((a: { title: string }) => a.title),
    'Keyword matches only, up to 25. Check the land manager for closures.',
  ].join('\n')
}
async function weather(point: LngLat, signal: AbortSignal) {
  const w = readForecast(await get(forecastUrl(point), signal))
  return [
    'Open-Meteo · trailhead · ' + w.date + ' ' + w.at + ' · ' + w.temperature + ' · ' + w.condition,
    ...w.days.map((d) => d.day + ' · ' + d.condition + ' · ' + d.low + ' to ' + d.high + ' · ' + d.precip),
  ].join('\n')
}
export async function conditions(points: LngLat[], area: string, signal: AbortSignal) {
  const reports = await Promise.all(
    [weather(points[0], signal), fires(points, signal), parks(area, signal)].map((job, i) =>
      job.catch(
        () => ['Weather', 'BCWS fires', 'BC Parks advisories'][i] + ' unavailable · check the source directly.',
      ),
    ),
  )
  return [
    'Requested ' + new Date().toLocaleDateString() + ' · ' + clock(Date.now()),
    ...reports,
    'Coverage is incomplete. Check official sources even when searches find nothing.',
  ]
}
