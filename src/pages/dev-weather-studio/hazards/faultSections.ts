import type { Linework } from './earthquakeContext'
import { features, number, text, type HazardRecord, type Props } from './records'
import { readJson } from './transport'

export const FAULT_SOURCE = 'weather-studio-fault-sections'
export const FAULT_CREDIT = 'USGS NSHM 2023 · Western US & Alaska · CC0'
export const FAULT_COLOR = '#d4acff'
export const WEST_RELEASE = 'https://doi.org/10.5066/P9AWINWZ'
export const ALASKA_RELEASE = 'https://doi.org/10.5066/P97NRR0F'

// The USGS layer also contains sections from other releases and geometries
// serving as proxies for distributed fault zones. Select only these two
// 2023 model inputs by their ScienceBase child records.
const WEST = 'https://www.sciencebase.gov/catalog/item/655bebe7d34ee4b6e05cc19f'
const ALASKA = 'https://www.sciencebase.gov/catalog/item/60b6a9d6d34e86b93884890e'
const service = 'https://services.arcgis.com/v01gqwM5QqNysAAi/arcgis/rest/services/USGS_NSHM_Features/FeatureServer/5'
export const FAULT_URL =
  service +
  '/query?' +
  new URLSearchParams({
    where: "SB_link IN ('" + WEST + "','" + ALASKA + "') AND (Proxy='No' OR Proxy IS NULL)",
    outFields: 'OBJECTID,FaultID,FaultName,State,FaultDip,Rake,Proxy,SB_link',
    orderByFields: 'OBJECTID ASC',
    outSR: '4326',
    returnGeometry: 'true',
    f: 'geojson',
    geometryPrecision: '5',
  })

export function readFaultSections(json: Props) {
  if (json.exceededTransferLimit || (json.properties as Props)?.exceededTransferLimit)
    throw new Error('Incomplete USGS fault sections')
  const lines: Linework = { type: 'FeatureCollection', features: [] }
  const records = new Map<number, HazardRecord>()
  for (const { geometry, properties: p } of features(json)) {
    if (geometry.type !== 'LineString' && geometry.type !== 'MultiLineString') continue
    if ((p.SB_link !== WEST && p.SB_link !== ALASKA) || (p.Proxy !== 'No' && p.Proxy !== null)) continue
    const faultId = number(p.FaultID)
    const label = text(p.FaultName)
    if (faultId === undefined || !Number.isSafeInteger(faultId) || !label || records.has(faultId)) continue
    const dip = number(p.FaultDip)
    const rake = number(p.Rake)
    const properties = { label, color: FAULT_COLOR, faultId }
    lines.features.push({ type: 'Feature', geometry, properties })
    records.set(faultId, {
      geometry,
      title: label,
      color: FAULT_COLOR,
      subtitle: 'Modelled crustal fault section',
      rows: [
        ['Section ID', faultId],
        ['Region code', text(p.State)],
        ['Dip', dip !== undefined && dip >= 0 && dip <= 90 ? dip + '°' : undefined],
        ['Rake', rake !== undefined && Math.abs(rake) <= 180 ? rake + '°' : undefined],
      ],
      note: 'Dip is the slope of the fault plane. Rake describes slip along it. Proximity cannot establish which fault produced an earthquake.',
      url: p.SB_link === WEST ? WEST_RELEASE : ALASKA_RELEASE,
    })
  }
  if (!records.size) throw new Error('No USGS fault sections')
  return { lines, records }
}

export async function faultSections(url: string, signal: AbortSignal) {
  return readFaultSections((await readJson(url, signal)).json)
}
