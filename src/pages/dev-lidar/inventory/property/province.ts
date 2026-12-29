import { DATABC_WFS } from '@/lib/forestry/wfsReads'
import { bounds, lonLat, type Shape, type XY } from './grid'

export const vegetationLayer = 'pub:WHSE_FOREST_VEGETATION.VEG_COMP_LYR_R1_POLY'
export const parcelLayer = 'pub:WHSE_CADASTRE.PMBC_PARCEL_FABRIC_POLY_SVW'
export const parcelColumns = 'PARCEL_FABRIC_POLY_ID,SHAPE'
export const vegetationColumns = [
  'FEATURE_ID',
  'GEOMETRY',
  'BEC_ZONE_CODE',
  'REFERENCE_YEAR',
  'PROJ_HEIGHT_1',
  'PROJ_AGE_1',
  'CROWN_CLOSURE',
  'BASAL_AREA',
  'VRI_LIVE_STEMS_PER_HA',
  'VRI_DEAD_STEMS_PER_HA',
  ...['WHOLE_STEM', 'BRANCH', 'BARK', 'FOLIAGE'].map((k) => k + '_BIOMASS_PER_HA'),
  ...[1, 2, 3, 4, 5, 6].flatMap((i) => ['SPECIES_CD_' + i, 'SPECIES_PCT_' + i]),
].join(',')

export const vegetationFilter = (bb: number[]) => 'BBOX(GEOMETRY,' + bb.join(',') + ",'EPSG:4326')"
// CQL point literals otherwise take the native layer CRS (BC Albers).
export const parcelFilter = ([lon, lat]: XY) => 'INTERSECTS(SHAPE,SRID=4326;POINT(' + lon + ' ' + lat + '))'

function download(typeNames: string, propertyName: string, filter: string) {
  return (
    DATABC_WFS +
    '?' +
    new URLSearchParams({
      service: 'WFS',
      version: '2.0.0',
      request: 'GetFeature',
      typeNames,
      outputFormat: 'application/json',
      srsName: 'EPSG:4326',
      CQL_FILTER: filter,
      propertyName,
      count: '1000',
    }).toString()
  )
}
export const parcelFile = (p: XY) => download(parcelLayer, parcelColumns, parcelFilter(p))
export const vegetationFile = (shape: Shape) =>
  download(vegetationLayer, vegetationColumns, vegetationFilter(bounds(lonLat(shape))))
