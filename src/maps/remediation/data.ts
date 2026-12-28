import { checkSiteCount, remediationResource, REMEDIATION_R2_BASE, type RemediationManifest } from './snapshot'
import { fetchGzipText, fetchJson } from '@/lib/fetchJson'
import { sha256Hex } from '@/lib/sha256'

export const REMEDIATION_CATALOGUE = 'https://catalogue.data.gov.bc.ca/dataset/environmental-remediation-sites'
export const REMEDIATION_ARCGIS =
  'https://delivery.maps.gov.bc.ca/arcgis/rest/services/whse/bcgw_pub_whse_waste/MapServer/3'
export type SiteProperties = {
  siteId: number
  name: string | null
  address: string | null
  description: string | null
  victoriaFile: string | null
  regionalFile: string | null
}
export type Site = GeoJSON.Feature<GeoJSON.Point, SiteProperties>
export type SiteCollection = GeoJSON.FeatureCollection<GeoJSON.Point, SiteProperties>
export function filterSites(collection: SiteCollection, search: string): SiteCollection {
  const terms = search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  if (terms.length === 0) return collection
  return {
    type: 'FeatureCollection',
    features: collection.features.filter(({ properties: p }) => {
      const text = [p.siteId, p.name, p.address, p.victoriaFile, p.regionalFile].join(' ').toLocaleLowerCase()
      return terms.every((term) => text.includes(term))
    }),
  }
}

export async function loadRemediation(signal: AbortSignal) {
  const base = import.meta.env.DEV ? '/__dev_remediation/' : REMEDIATION_R2_BASE
  let manifest: RemediationManifest
  try {
    manifest = await fetchJson<RemediationManifest>(`${base}map-manifest.json`, signal)
  } catch (error) {
    if (signal.aborted) throw error
    throw new Error('Remediation snapshot unavailable. Retry, or run npm run remediation:sync for local review.')
  }
  const data = await fetchGzipText(base + remediationResource(manifest), signal)
  const digest = await sha256Hex(data)
  if (digest !== manifest.sha256) throw new Error('Snapshot integrity check failed.')
  const collection = JSON.parse(data) as SiteCollection
  if (collection.type !== 'FeatureCollection' || !Array.isArray(collection.features))
    throw new Error('Invalid registry collection.')
  checkSiteCount(manifest, collection.features.length)
  return { manifest, collection }
}
