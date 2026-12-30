import { haversineKm } from '@/lib/geo'
import { nearestSite as nearest } from '@/lib/weather/ecccSites'
import { ALL_NEXRAD_SITES } from '@/lib/weather/nexradSites'
import { stationGrid } from './grid'

export const radarSites = Object.fromEntries(ALL_NEXRAD_SITES.map(({ id, name }) => [id, name]))
// Slidell's archive is still available. Hammond replaced it for recent scans.
const openSites = ALL_NEXRAD_SITES.filter(({ id }) => id !== 'KLIX')
const quick = [
  'KATX',
  'KLGX',
  'KOTX',
  'KRTX',
  'KMSX',
  'PACG',
  'PAHG',
  'KTLX',
  'KSGF',
  'KTBW',
  'KDDC',
  'KFWS',
  'KHGX',
  'KFTG',
  'KLOT',
  'KAMX',
  'KOKX',
]
export const siteGroups = [
  { title: 'Quick picks', sites: quick },
  { title: 'More US sites', sites: Object.keys(radarSites).filter((code) => !quick.includes(code)) },
]

/** Great-circle distance to the map centre. A directory point estimates
 * coverage only. Loaded grids always use the scan's measured site location.
 */
export function nearestSite({ lng, lat }: { lng: number; lat: number }) {
  const { id: site, longitude, latitude } = nearest(openSites, lat, lng)!
  const [west, south, east, north] = stationGrid({ longitude, latitude }).bounds
  const wrapped = lng + 360 * Math.round((longitude - lng) / 360)
  const inside = wrapped >= west && wrapped <= east && lat >= south && lat <= north
  return { site, inside, km: Math.round(haversineKm(lat, lng, latitude, longitude)) }
}
