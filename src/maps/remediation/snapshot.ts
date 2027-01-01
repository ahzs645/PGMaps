/** A published release is one immutable object. Never follow a path supplied
 * by a manifest until it matches the digest and the expected filename. */
export const REMEDIATION_R2_BASE = 'https://data.map.ahmad.sh/bc/environmental-remediation/v1/'
export const SITE_RECORDS_URL =
  'https://www2.gov.bc.ca/gov/content/environment/air-land-water/site-remediation/site-information'

export interface RemediationManifest {
  schemaVersion: number
  downloadedAt: string
  featureCount: number
  resource: string
  bytes: number
  gzipBytes: number
  sha256: string
  license: string
}

export function remediationResource(manifest: RemediationManifest) {
  if (
    manifest?.schemaVersion !== 1 ||
    !/^[a-f0-9]{64}$/.test(manifest.sha256) ||
    manifest.resource !== 'sites-' + manifest.sha256 + '.geojson.gz' ||
    !Number.isSafeInteger(manifest.featureCount) ||
    manifest.featureCount < 1
  )
    throw new Error('Unrecognized remediation snapshot manifest.')
  return manifest.resource
}

export function checkSiteCount(manifest: RemediationManifest, count: number) {
  if (count !== manifest.featureCount) throw new Error('Snapshot count does not match its manifest.')
}
