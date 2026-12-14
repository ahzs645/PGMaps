import type { MapAppId } from './catalogue'
import { openingViews, CANUE_V2_AGGREGATES_BASE_URL } from './defaults'
import {
  BOUNDARY_CODE_PROPERTY_BY_LEVEL,
  BOUNDARY_FILE_BY_LEVEL,
  BOUNDARY_NAME_PROPERTY_BY_LEVEL,
} from '../studyArea/options'

type Region = { file: string; label: string; id: string; name: string; credit: string; province?: boolean }
const health = (level: keyof typeof BOUNDARY_FILE_BY_LEVEL, label: string): Region => ({
  file: '/data/boundaries/BCMoH/' + BOUNDARY_FILE_BY_LEVEL[level],
  label,
  id: BOUNDARY_CODE_PROPERTY_BY_LEVEL[level],
  name: BOUNDARY_NAME_PROPERTY_BY_LEVEL[level],
  province: true,
  credit: 'B.C. Ministry of Health',
})
const census = (level: string, label: string): Region => ({
  file: '/data/census/prince_george_' + level + '.geo.json',
  label,
  id: 'id',
  name: 'name',
  credit: 'Statistics Canada · Census',
})
export const regions = {
  da: census('da', 'Dissemination areas'),
  ct: census('ct', 'Census tracts'),
  db: census('db', 'Dissemination blocks'),
  cd: census('cd', 'Census divisions'),
  csd: census('csd', 'Census subdivisions'),
  chsa: health('chsa', 'Community health service areas'),
  lha: health('lha', 'Local health areas'),
  hsda: health('hsda', 'Health service delivery areas'),
  healthAuthority: health('healthAuthority', 'Health authorities'),
  regionalDistrict: {
    file: '/data/boundaries/BC/regional_districts.geojson',
    label: 'Regional districts',
    id: 'LGL_ADMIN_AREA_ID',
    name: 'ADMIN_AREA_NAME',
    credit: 'Province of B.C.',
    province: true,
  },
  secondarySchoolCatchment: {
    file: '/data/boundaries/CityPG/secondary_school_catchments.geojson',
    label: 'Secondary catchments',
    id: 'OBJECTID',
    name: 'SchoolNam',
    credit: 'City of Prince George',
    province: false,
  },
  elementarySchoolCatchment: {
    file: '/data/boundaries/CityPG/elementary_school_catchments.geojson',
    label: 'Elementary catchments',
    id: 'OBJECTID',
    name: 'SchoolName',
    credit: 'City of Prince George',
    province: false,
  },
  communityPolygon: {
    file: '/data/walkability/community_walkability.geojson',
    label: 'Communities',
    id: 'communityId',
    name: 'communityName',
    credit: 'City of Prince George · PGMaps walkability',
    province: false,
  },
} satisfies Record<string, Region>
export type AreaLevel = keyof typeof regions
export const referenceLevels: readonly AreaLevel[] = [
  'communityPolygon',
  'ct',
  'da',
  'db',
  'elementarySchoolCatchment',
  'secondarySchoolCatchment',
  'regionalDistrict',
  'healthAuthority',
  'hsda',
  'lha',
  'chsa',
]
export const labLevels = [openingViews.labs.level, 'ct', 'da'] as const
export type LabLevel = (typeof labLevels)[number]
const measuredLevels: Partial<Record<MapAppId, readonly AreaLevel[]>> = {
  canue: [openingViews.canue.level, 'lha', 'hsda', 'healthAuthority', 'ct', 'da', 'db'],
  census: [openingViews.census.level, 'ct', 'db', 'csd', 'cd'],
  index: labLevels,
  density: labLevels,
  correlate: labLevels,
}
/** Only offer recomputation where we actually have measurements for that geography. */
export function areaLevels(app: MapAppId) {
  return measuredLevels[app]
}
export function canueAggregate(level: AreaLevel) {
  const { family, year } = openingViews.canue
  const source = regions[level].province ? 'bcHealth' : 'census'
  return [CANUE_V2_AGGREGATES_BASE_URL, source, level, family + '_' + year + '_aggregate.json'].join('/')
}
