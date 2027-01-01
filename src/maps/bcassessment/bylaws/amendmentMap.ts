import { mappedAmendmentPids } from './zoningHistory'
import { exhibitsForYear } from './zoningInventory'
import { normalizePid } from './cityLayers'

export function amendmentMap<T>(
  year: string,
  addresses: boolean,
  rows: readonly T[],
  parcel: (row: T) => { id?: string; pid?: string | null; geometry?: GeoJSON.Geometry | null },
): GeoJSON.FeatureCollection {
  const pids = mappedAmendmentPids(year)
  const civicPids = addresses ? mappedAmendmentPids(year, true) : new Set<string>()
  const features: GeoJSON.Feature[] = []
  for (const row of rows) {
    const { id, pid, geometry } = parcel(row)
    const key = normalizePid(pid ?? null) ?? ''
    const precise = pids.has(key)
    if (geometry && (precise || civicPids.has(key)))
      features.push({ type: 'Feature', geometry, properties: { id, precise } })
  }
  features.push(...exhibitsForYear(year))
  return { type: 'FeatureCollection', features }
}

export { AMENDMENT_YEARS } from './zoningHistory'
