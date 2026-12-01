/**
 * BC Albers (EPSG:3005) and WGS84, for areas measured in hectares on the ground: one definition the
 * old forest calculation, the ground reads and the AVAST tool share. DOM- and network-free.
 */
import proj4 from 'proj4'

proj4.defs(
  'EPSG:3005',
  '+proj=aea +lat_1=50 +lat_2=58.5 +lat_0=45 +lon_0=-126 +x_0=1000000 +y_0=0 +datum=NAD83 +units=m +no_defs',
)
const albers = proj4('EPSG:3005', 'EPSG:4326')

export const lngLatToAlbers = (lng: number, lat: number) => albers.inverse([lng, lat]) as [number, number]
export const albersToLngLat = (x: number, y: number) => albers.forward([x, y]) as [number, number]
