/** Live BC River Forecast Centre services used by the station and basin layers. */
export const BC_RFC_ARCGIS_ROOT = 'https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services'
export const BC_RFC_SNOW_BASINS_URL = `${BC_RFC_ARCGIS_ROOT}/Snow_Basins_Indices_View/FeatureServer/0/query?where=1%3D1&outFields=*&returnGeometry=true&f=geojson&resultRecordCount=1000`
