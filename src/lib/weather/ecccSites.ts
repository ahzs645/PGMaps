/**
 * ECCC's radar sites and the per-site images MSC Datamart publishes for each scan (every 6 minutes):
 * dual-pol precipitation estimates (DPQPE) for rain and snow, and constant-altitude reflectivity
 * (CAPPI) at 1.5 km for rain and 1.0 km for snow, the last with an accessible-colour version.
 * They are pictures with their own base map and legend, and Datamart sends no CORS headers, so a
 * page can show them (an `<img>`), not read or reproject them. Open Government Licence – Canada.
 *
 * Positions are the middle of each site's 0–10 km ring in ECCC's radar impact-zone file
 * (`/today/radar/visibility/20250113_MSC_Radar-ImpactZones.json`), read on 14 December 2026.
 * DOM-free.
 */

export const DATAMART = 'https://dd.weather.gc.ca'
export const DATAMART_CREDIT = 'Environment and Climate Change Canada, MSC Datamart, Open Government Licence – Canada'

export interface EcccRadarSite {
  id: string
  name: string
  latitude: number
  longitude: number
}

export const ECCC_RADAR_SITES: readonly EcccRadarSite[] = [
  { id: 'CASAG', name: 'Aldergrove', latitude: 49.016, longitude: -122.487 },
  { id: 'CASBE', name: 'Bethune', latitude: 50.571, longitude: -105.183 },
  { id: 'CASBI', name: 'Britt', latitude: 45.793, longitude: -80.534 },
  { id: 'CASBV', name: 'Blainville', latitude: 45.706, longitude: -73.859 },
  { id: 'CASCL', name: 'Cold Lake', latitude: 54.379, longitude: -110.061 },
  { id: 'CASCM', name: 'Chipman', latitude: 46.222, longitude: -65.699 },
  { id: 'CASCV', name: 'Carvel', latitude: 53.561, longitude: -114.144 },
  { id: 'CASDR', name: 'Dryden', latitude: 49.858, longitude: -92.798 },
  { id: 'CASET', name: 'Exeter', latitude: 43.372, longitude: -81.381 },
  { id: 'CASFM', name: 'Fort McMurray', latitude: 56.376, longitude: -111.215 },
  { id: 'CASFT', name: 'Franktown', latitude: 45.041, longitude: -76.116 },
  { id: 'CASFW', name: 'Foxwarren', latitude: 50.549, longitude: -101.086 },
  { id: 'CASGO', name: 'Gore', latitude: 45.098, longitude: -63.705 },
  { id: 'CASHP', name: 'Halfmoon Peak', latitude: 49.527, longitude: -123.854 },
  { id: 'CASHR', name: 'Holyrood', latitude: 47.327, longitude: -53.127 },
  { id: 'CASKR', name: 'King City', latitude: 43.964, longitude: -79.573 },
  { id: 'CASLA', name: 'Landrienne', latitude: 48.551, longitude: -77.808 },
  { id: 'CASMA', name: 'Mt. Apica', latitude: 47.978, longitude: -71.431 },
  { id: 'CASMB', name: 'Marion Bridge', latitude: 45.95, longitude: -60.205 },
  { id: 'CASMM', name: 'Marble Mountain', latitude: 48.93, longitude: -57.835 },
  { id: 'CASMR', name: 'Montreal River Harbour', latitude: 47.248, longitude: -84.597 },
  { id: 'CASPG', name: 'Prince George', latitude: 53.615, longitude: -122.955 },
  { id: 'CASRA', name: 'Radisson', latitude: 52.52, longitude: -107.443 },
  { id: 'CASRF', name: 'Smooth Rock Falls', latitude: 49.281, longitude: -81.794 },
  { id: 'CASSF', name: 'Ste-Françoise', latitude: 46.449, longitude: -71.914 },
  { id: 'CASSM', name: 'Strathmore', latitude: 51.206, longitude: -113.399 },
  { id: 'CASSN', name: 'Shuniah', latitude: 48.596, longitude: -89.1 },
  { id: 'CASSR', name: 'Spirit River', latitude: 55.695, longitude: -119.23 },
  { id: 'CASSS', name: 'Silver Star Mountain', latitude: 50.369, longitude: -119.064 },
  { id: 'CASSU', name: 'Schuler', latitude: 50.313, longitude: -110.195 },
  { id: 'CASVD', name: 'Val d’Irène', latitude: 48.48, longitude: -67.601 },
  { id: 'CASWL', name: 'Woodlands', latitude: 50.153, longitude: -97.78 },
]

export type SiteImageKind = 'dpqpeRain' | 'dpqpeSnow' | 'cappiRain' | 'cappiSnow'

export const SITE_IMAGE_KINDS: readonly { kind: SiteImageKind; label: string }[] = [
  { kind: 'dpqpeRain', label: 'Precipitation estimate: rain (mm/h)' },
  { kind: 'dpqpeSnow', label: 'Precipitation estimate: snow (cm/h)' },
  { kind: 'cappiRain', label: 'Reflectivity at 1.5 km: rain' },
  { kind: 'cappiSnow', label: 'Reflectivity at 1.0 km: snow' },
]

/** Datamart names its scans on a 6-minute step; a time between them takes the one before. */
export const SCAN_STEP_MS = 6 * 60_000

export function scanTime(at: string | number): Date {
  const ms = typeof at === 'number' ? at : Date.parse(at)
  return new Date(Math.floor(ms / SCAN_STEP_MS) * SCAN_STEP_MS)
}

const pad = (n: number) => String(n).padStart(2, '0')

/**
 * The image of a site's scan at `at` (rounded down to the scan), from the day's dated folder, which
 * Datamart keeps for some days, unlike `today/`. `accessible` asks for the CAPPI's colour-blind-safe
 * version (the estimates have none).
 */
export function siteImageUrl(site: string, kind: SiteImageKind, at: string | number, accessible = false): string {
  const t = scanTime(at)
  const day = `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}`
  const hhmm = `${pad(t.getUTCHours())}${pad(t.getUTCMinutes())}`
  if (kind === 'dpqpeRain' || kind === 'dpqpeSnow') {
    const name = `${day}T${hhmm}Z_MSC_Radar-DPQPE_${site}_${kind === 'dpqpeRain' ? 'Rain' : 'Snow'}.gif`
    return `${DATAMART}/${day}/WXO-DD/radar/DPQPE/GIF/${site}/${name}`
  }
  const product = kind === 'cappiRain' ? 'CAPPI_1.5_RAIN' : 'CAPPI_1.0_SNOW'
  return `${DATAMART}/${day}/WXO-DD/radar/CAPPI/GIF/${site}/${day}${hhmm}_${site}_${product}${accessible ? '_A11Y' : ''}.gif`
}

/** The site nearest a point on the sphere, so it also holds across the date line and on a repeated map world. */
export function nearestSite<T extends { latitude: number; longitude: number }>(
  sites: readonly T[],
  latitude: number,
  longitude: number,
): T | null {
  const rad = Math.PI / 180
  const lat = latitude * rad
  let best: T | null = null
  let largest = -Infinity
  for (const site of sites) {
    const phi = site.latitude * rad
    const cosine =
      Math.sin(phi) * Math.sin(lat) + Math.cos(phi) * Math.cos(lat) * Math.cos((site.longitude - longitude) * rad)
    if (cosine > largest) {
      best = site
      largest = cosine
    }
  }
  return best
}
