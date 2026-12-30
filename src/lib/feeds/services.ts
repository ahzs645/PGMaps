/** Public services more than one view reads. One address each, so a moved service is fixed in one place. */

export const CITY_OPEN_DATA = 'https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services'
export const CITY_PERMITS_LAYER = `${CITY_OPEN_DATA}/Building_Permit_Applications/FeatureServer/3`

const BC_GOV_SERVICES = 'https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services'
export const BCWS_ACTIVE_FIRES_LAYER = `${BC_GOV_SERVICES}/BCWS_ActiveFires_PublicView/FeatureServer/0`
export const BCWS_FIRE_PERIMETERS_LAYER = `${BC_GOV_SERVICES}/BCWS_FirePerimeters_PublicView/FeatureServer/0`

/** Any query of the active fire points as GeoJSON in longitude and latitude. The default leaves out those declared out. */
export function activeFiresUrl(filters: Record<string, string> = {}) {
  const query = new URLSearchParams({
    where: "FIRE_STATUS <> 'Out'",
    outFields: '*',
    outSR: '4326',
    f: 'geojson',
    ...filters,
  })
  return `${BCWS_ACTIVE_FIRES_LAYER}/query?${query}`
}

export const USGS_EARTHQUAKES = 'https://earthquake.usgs.gov'
/** Magnitude 2.5 and over, worldwide, for the past week. */
export const USGS_WEEK_URL = `${USGS_EARTHQUAKES}/earthquakes/feed/v1.0/summary/2.5_week.geojson`
/** The searchable catalogue. */
export const USGS_CATALOGUE_URL = `${USGS_EARTHQUAKES}/fdsnws/event/1`
export const usgsEventDetailUrl = (id: string) => `${USGS_EARTHQUAKES}/earthquakes/feed/v1.0/detail/${id}.geojson`
