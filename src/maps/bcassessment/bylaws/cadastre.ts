import { queryCityPolygons, type CityFeature } from './cityLayers'
import { CITY_CADASTRE } from './sources'

/** The City's recorded attribute only. Spatial Schedule A comparison is separate. */
export function cadastreZones(features: CityFeature[]) {
  return Array.from(
    new Set(
      features.flatMap((feature) => {
        const field = feature.properties.Zoning
        return typeof field === 'string'
          ? field
              .split(';')
              .map((code) => code.trim())
              .filter(Boolean)
          : []
      }),
    ),
  ).sort()
}

export function readCityCadastre(pid: string, signal: AbortSignal) {
  return queryCityPolygons(
    CITY_CADASTRE,
    ['Zoning', 'CivicAddress', 'LotID', 'DistrictLotID', 'LegalPlanID', 'BlockID'],
    signal,
    { pid },
  )
}
