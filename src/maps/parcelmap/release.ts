const BASE = 'https://data.map.ahmad.sh/bc/parcelmap/v1/'
export const parcelTileURL = BASE + 'public-land-candidates.pmtiles'
export const parcelManifestURL = BASE + 'public-land-candidates-pmtiles.json'
export const parcelSourceLayer = 'candidate_parcels'
export type ParcelManifest = {
  schemaVersion: number
  layer: string
  featureCount: number
  resource: string
  pmtilesSha256: string
  sourceLastModified: string
  scope: string
}

export function validateParcelManifest(result: ParcelManifest) {
  if (
    result.schemaVersion !== 1 ||
    result.layer !== parcelSourceLayer ||
    !Number.isSafeInteger(result.featureCount) ||
    result.featureCount <= 0 ||
    !/^[a-f0-9]{64}$/.test(result.pmtilesSha256) ||
    BASE + result.resource !== parcelTileURL
  ) {
    throw new Error('Unrecognized ParcelMap release manifest.')
  }

  return result
}
