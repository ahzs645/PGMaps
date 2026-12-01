/**
 * LidarBC's acquisition status over an area: planned, flown or available, by year. Shared by the
 * road designer's **Load 1 m DEM** (LidarBC source) and the LiDAR coverage page's area check.
 *
 * No DOM and no network: `fetch` is passed in.
 */

/**
 * LidarBC's acquisition-status layer, the one behind its availability dashboard
 * (https://bcgov03.maps.arcgis.com/apps/dashboards/5dd565b56e6140128f32b4d51ddd6dd7). It says where
 * LiDAR is planned, flown ("Actual Acquisition") or available, by year; it is the only public sign
 * of data flown but not yet published. The service is named "Progress_Dummy_Data" by its owner, so a
 * status is a lead to confirm with LidarBC (lidar@gov.bc.ca), never a promise of a release.
 */
export const LIDAR_BC_STATUS_LAYER =
  'https://services1.arcgis.com/xeMpV7tU1t4KD3Ei/arcgis/rest/services/LidarBC_Progress_Dummy_Data/FeatureServer/0'

export interface LidarBcStatus {
  /** "Planned Acquisition", "Actual Acquisition" or "Available", as the layer states it. */
  status: string
  year: number | null
}

/** The distinct statuses in the layer's answer, flown and available before planned, newest first. */
export function parseLidarBcStatus(json: unknown): LidarBcStatus[] {
  const answer = json as { features?: { attributes?: Record<string, unknown> }[]; error?: { message?: string } }
  if (answer?.error) throw Error(`LidarBC status: ${answer.error.message ?? 'the query failed'}`)
  if (!Array.isArray(answer?.features)) throw Error('The LidarBC status layer returned no list.')
  const seen = new Map<string, LidarBcStatus>()
  for (const { attributes: a = {} } of answer.features) {
    const status = String(a.status_of_availability ?? '').trim()
    if (!status) continue
    const year =
      Number.isFinite(Number(a.availability_year)) && a.availability_year != null ? Number(a.availability_year) : null
    seen.set(`${status}|${year}`, { status, year })
  }
  const rank = (s: string) => (/^available/i.test(s) ? 0 : /actual/i.test(s) ? 1 : 2)
  return [...seen.values()].sort((a, b) => rank(a.status) - rank(b.status) || (b.year ?? 0) - (a.year ?? 0))
}

/** LidarBC's acquisition status over `ring` (lon/lat). */
export async function lidarBcStatus(
  ring: readonly (readonly [number, number])[],
  fetcher: typeof fetch,
  signal?: AbortSignal,
): Promise<LidarBcStatus[]> {
  const closed = ring.length && ring[0] !== ring.at(-1) ? [...ring, ring[0]] : [...ring]
  const body = new URLSearchParams({
    where: '1=1',
    geometry: JSON.stringify({ rings: [closed.map(([x, y]) => [Number(x.toFixed(6)), Number(y.toFixed(6))])] }),
    geometryType: 'esriGeometryPolygon',
    inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'status_of_availability,availability_year',
    returnGeometry: 'false',
    f: 'json',
  })
  const response = await fetcher(`${LIDAR_BC_STATUS_LAYER}/query`, {
    method: 'POST',
    body,
    signal,
    credentials: 'omit',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  })
  if (!response.ok) throw Error(`The LidarBC status layer did not answer (HTTP ${response.status}).`)
  return parseLidarBcStatus(await response.json())
}
