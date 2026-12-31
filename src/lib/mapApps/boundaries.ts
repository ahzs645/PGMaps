import type { MapAppId } from './catalogue'
import { openingViews } from './defaults'
import { aggregateUrl } from '../../maps/pgdata/canue/aggregatePath'
import {
  BOUNDARY_EXPLORER_SOURCE_OPTIONS,
  getLevelOptionsForSource,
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
const provincial = (path: string, label: string, credit = 'Province of B.C.'): Region => ({
  file: '/data/boundaries/' + path + '.geojson',
  label,
  id: 'boundaryCode',
  name: 'boundaryName',
  province: true,
  credit,
})
export const regions = {
  municipality: provincial('BC/municipalities', 'Municipalities'),
  bcerAdminZone: provincial('BCER/admin_zones', 'BCER admin zones', 'BC Energy Regulator'),
  nrArea: provincial('BCNR/nr_areas', 'Natural resource areas'),
  nrRegion: provincial('BCNR/nr_regions', 'Natural resource regions'),
  nrDistrict: provincial('BCNR/nr_districts', 'Natural resource districts'),
  rfcSnowBasin: provincial('BCSnowSurvey/snow_survey_admin_basins', 'Snow survey basins', 'BC River Forecast Centre'),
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
// Reference choices and the web explorer use the same grouping and order.
// Only offer a local action when Field knows the actual file and its schema.
export const boundaryDirectory = BOUNDARY_EXPLORER_SOURCE_OPTIONS.flatMap((source) =>
  getLevelOptionsForSource(source.value).map(({ value, label }) => {
    const level = Object.prototype.hasOwnProperty.call(regions, value) ? (value as AreaLevel) : undefined
    const coverage = level ? (regions[level].province ? 'British Columbia' : 'Prince George area') : undefined
    return { source, value, level, coverage, label: level ? regions[level].label : label }
  }),
)
export const referenceLevels: readonly AreaLevel[] = boundaryDirectory.flatMap(({ level }) => (level ? [level] : []))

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
export function canueAggregate(level: AreaLevel, selection: { family: string; year: number } = openingViews.canue) {
  const source = regions[level].province ? 'bcHealth' : 'census'
  return aggregateUrl(source, level, selection)
}
