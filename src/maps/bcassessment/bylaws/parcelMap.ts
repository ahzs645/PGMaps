export const PARCEL_MAP = {
  label: 'ParcelMap BC parcel fabric',
  url: 'https://catalogue.data.gov.bc.ca/dataset/parcelmap-bc-parcel-fabric',
  service: 'https://maps.gov.bc.ca/arcgis/rest/services/whse/bcgw_pub_whse_cadastre/MapServer/0',
}

export type ParcelMapArea =
  | { status: 'found'; squareMetres: number; plan: string | null }
  | { status: 'no-match' | 'ambiguous' | 'unavailable' }

export async function readParcelMapArea(pid: string, signal: AbortSignal): Promise<ParcelMapArea> {
  if (!/^\d{9}$/.test(pid)) throw new Error('Invalid cadastral PID.')
  const query = new URLSearchParams({
    f: 'json',
    where: `PID = '${pid}' AND PARCEL_STATUS = 'Active'`,
    outFields: 'PID,PLAN_NUMBER,FEATURE_AREA_SQM',
    returnGeometry: 'false',
  })
  const response = await fetch(`${PARCEL_MAP.service}/query?${query}`, { signal, credentials: 'omit' })
  if (!response.ok) throw new Error('ParcelMap BC could not be loaded.')
  const data = (await response.json()) as {
    features?: { attributes?: { PID?: string; FEATURE_AREA_SQM?: number; PLAN_NUMBER?: string } }[]
    exceededTransferLimit?: boolean
  }
  if (!Array.isArray(data.features)) throw new Error('ParcelMap BC did not return parcel records.')
  if (data.exceededTransferLimit || data.features.length > 1) return { status: 'ambiguous' }
  if (!data.features.length) return { status: 'no-match' }
  const record = data.features[0].attributes
  const squareMetres = record?.FEATURE_AREA_SQM
  if (record?.PID !== pid || typeof squareMetres !== 'number' || !Number.isFinite(squareMetres) || squareMetres <= 0) {
    return { status: 'unavailable' }
  }
  return { status: 'found', squareMetres, plan: record.PLAN_NUMBER?.trim() || null }
}

export function areaCutoffsDiffer(assessment: number, parcelMap: number): boolean {
  return (
    assessment <= 280 !== parcelMap <= 280 ||
    assessment >= 281 !== parcelMap >= 281 ||
    assessment < 4050 !== parcelMap < 4050 ||
    assessment <= 4050 !== parcelMap <= 4050
  )
}
