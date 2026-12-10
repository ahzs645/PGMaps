import { ZONE_SECTIONS } from './zoneSections'

const city = 'https://gishub.princegeorge.ca/server/rest/services/GroupMapServices'
const pdf = 'https://www.princegeorge.ca/sites/default/files'
const zoning = `${pdf}/2026-12/BL7850_CONSOLIDATED_2026-11-30.pdf`
const ocp = `${pdf}/2026-08/BL9525_CONSOLIDATED_2026-08-17.pdf`
const servicing = `${pdf}/2025-10/BL%208618_CONSOLIDATED_2025-10-20%20-%20FINAL.pdf`
const soil = `${pdf}/2023-04/BL9030_CONSOLIDATED_Mar_16_2021.PDF`

export interface BylawLink {
  label: string
  url: string
}

export interface OverlaySource {
  id: string
  label: string
  service?: string
  field?: string
  bylaw: BylawLink
  also?: BylawLink[]
  review?: string
  designation?: boolean
}

function section(doc: string, page: number, label: string): BylawLink {
  return { label, url: `${doc}#page=${page}` }
}

export function zoneProvision(code: string): BylawLink | undefined {
  const match = ZONE_SECTIONS[code.replace(/[a-z]+$/, '')]
  return Array.isArray(match) ? section(zoning, match[1], `Zoning Bylaw 7850 § ${match[0]}`) : undefined
}

export const CITY_BOUNDARY =
  'https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services/OpenData_Cadastre/FeatureServer/0'
export const CITY_CADASTRE = `${city}/Cadastre/FeatureServer/6`
export const LEGACY_OCP_REPEAL = section(ocp, 4, 'OCP Bylaw 9525 § 4 · repeal of Bylaw 8383')
export const DELETED_ZONING_SCHEDULE_G = section(zoning, 232, 'Zoning Bylaw 7850 · Schedule G deletion')
export const GISCOME_REZONING = section(zoning, 5, 'Bylaw 9546 · 4330 Giscome Road rezoning to M2')
export const URBAN_CONTAINMENT_ID = 'ocp-urban-containment'

const housingManual =
  'https://www2.gov.bc.ca/assets/gov/housing-and-tenancy/tools-for-government/local-governments-and-housing/ssmuh_provincial_policy_manual.pdf'
const localGovernmentAct = 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/r15001_14'
const zoningRegulation = 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/262_2023'

export const HOUSING_SOURCES = {
  cityConditions: section(zoning, 78, 'Zoning Bylaw 7850 § 5.18 · local conditions'),
  citySchedule: section(zoning, 236, 'Zoning Bylaw 7850 · Schedule K map index'),
  cityTransit: section(zoning, 235, 'Zoning Bylaw 7850 · Schedule J, transit-oriented area'),
  cityTransitParking: section(zoning, 92, 'Zoning Bylaw 7850 · Table 7.4, UNBC parking exemption'),
  cityParking: section(zoning, 84, 'Zoning Bylaw 7850 § 7.1.12 · parking in required yards'),
  act: { label: 'Local Government Act § 481.3 · housing requirements', url: `${localGovernmentAct}#section481.3` },
  actExemptions: { label: 'Local Government Act § 481.4 · exemptions', url: `${localGovernmentAct}#section481.4` },
  actParking: {
    label: 'Local Government Act § 525.2 · residential parking',
    url: `${localGovernmentAct}#section525.2`,
  },
  regulation: { label: 'B.C. Reg. 262/2023 § 2 · unit and bus-stop thresholds', url: `${zoningRegulation}#section2` },
  regulationExemptions: {
    label: 'B.C. Reg. 262/2023 § 3 · hazards and transit-oriented areas',
    url: `${zoningRegulation}#section3`,
  },
  manual: section(housingManual, 12, 'Provincial manual · Table 1, density requirements'),
  manualSixUnits: section(housingManual, 13, 'Provincial manual · Table 1, six-unit row'),
  manualSites: section(housingManual, 79, 'Provincial manual · Part 4, recommended site standards'),
  manualGis: section(housingManual, 88, 'Provincial manual · Appendix B, parcel GIS workflow'),
  manualPermits: section(housingManual, 55, 'Provincial manual · Part 3, development permit areas'),
  manualServicing: section(housingManual, 71, 'Provincial manual · Part 3, infrastructure and servicing'),
}

const HOUSING_ZONE_SECTIONS: Readonly<Record<string, readonly [string, number]>> = {
  AR3: ['9.5.5', 124],
  RS1: ['10.1.5', 128],
  RS2: ['10.2.5', 130],
  RS3: ['10.3.5', 132],
  RS4: ['10.4.6', 134],
  RT1: ['10.6.5', 137],
  RT2: ['10.7.5', 139],
  Z9: ['15.9.5', 206],
  Z14: ['15.14.5', 213],
}

export function housingZoneProvision(code: string): BylawLink | undefined {
  const match = HOUSING_ZONE_SECTIONS[code.replace(/m$/, '')]
  return Array.isArray(match)
    ? section(zoning, match[1], `Zoning Bylaw 7850 § ${match[0]} · ${code} density`)
    : undefined
}

const SUBDIVISION: Readonly<Record<string, { section: string; minimum: string; review?: string }>> = {
  AR3: {
    section: '9.5.4',
    minimum: '0.4 ha (4,000 m²)',
    review: '§ 5.18 prints 4,050 m² and 0.4 ha together. Those figures differ by 50 m². Verify which quantity applies.',
  },
  RS1: { section: '10.1.4', minimum: '845 m²' },
  RS2: { section: '10.2.4', minimum: '500 m²' },
  RS3: { section: '10.3.4', minimum: '400 m²' },
  RS4: { section: '10.4.4', minimum: '225 m²' },
  RT1: {
    section: '10.6.4',
    minimum: '650 m² generally, 500 m² single detached, 325 m² for one attached side-by-side unit',
    review:
      'The width clause lists a 17 m general minimum and 15 m for single detached housing alongside a 12 m maximum. Verify how the City applies these widths.',
  },
  RT2: {
    section: '10.7.4',
    minimum: '500 m² generally, 400 m² single detached, 250 m² for one attached side-by-side unit',
  },
  Z9: { section: '15.9.4', minimum: '500 m² single detached or two-unit, 7,500 m² for other housing' },
  Z14: {
    section: '15.14.4',
    minimum: '500 m² generally, 400 m² single detached, 250 m² for one attached side-by-side unit',
  },
}

export function housingSubdivision(code: string) {
  const base = code.replace(/m$/, '')
  const provision = SUBDIVISION[base]
  if (!provision) return undefined
  return {
    code,
    minimum: provision.minimum,
    review: provision.review,
    link: section(zoning, HOUSING_ZONE_SECTIONS[base][1], `Zoning Bylaw 7850 § ${provision.section}`),
  }
}

export const ZONING_SOURCE = {
  id: 'zoning',
  label: 'Zoning',
  service: `${city}/Land_Use_Planning/FeatureServer/1`,
  field: 'ZONECODE',
  bylaw: section(zoning, 36, 'Zoning Bylaw 7850 § 1.5.1 · Schedule A'),
  also: [section(zoning, 40, 'Zoning Bylaw 7850 § 2.2.1 · boundary interpretation')],
  designation: true,
} satisfies OverlaySource

export const OCP_LAND_USE_ID = 'ocp-land-use'
export const SCHEDULE_J_ID = 'schedule-j'
export const BIA_APPENDIX_ID = 'bia-9507'
export const BIA_LEGACY_ID = 'bia'
export const ZONING_9446_ID = 'zoning-9446'
export const ZONING_9446_LINKS = [
  {
    label: 'Bylaw 9446 · Appendix A rezoning exhibit',
    url: 'https://pub-princegeorge.escribemeetings.com/filestream.ashx?DocumentId=33461#page=3',
  },
  {
    label: 'Council minutes · final adoption on June 23, 2025',
    url: 'https://pub-princegeorge.escribemeetings.com/filestream.ashx?DocumentId=33558#page=6',
  },
] as const

export const OVERLAYS: readonly OverlaySource[] = [
  ZONING_SOURCE,
  {
    id: ZONING_9446_ID,
    label: 'Vista Ridge rezoning · Bylaw 9446',
    bylaw: ZONING_9446_LINKS[0],
    also: [ZONING_9446_LINKS[1]],
    review:
      'Appendix A shows the portion rezoned from RS2 to RM5. Neighboring land marked “Remain RS2” falls outside this fill.',
  },
  {
    id: SCHEDULE_J_ID,
    label: 'UNBC transit-oriented area · Schedule J',
    field: 'tier',
    bylaw: HOUSING_SOURCES.cityTransit,
    also: [HOUSING_SOURCES.cityTransitParking],
    review:
      'Table 7.4 exempts lands identified on Schedule J from residential parking requirements, except parking required for people with disabilities.',
  },
  {
    id: URBAN_CONTAINMENT_ID,
    label: 'OCP urban containment boundary',
    service: `${city}/Official_Community_Plan_2025/FeatureServer/33`,
    bylaw: section(ocp, 74, 'OCP Bylaw 9525 · Schedule 1, Growth Management'),
  },
  {
    id: 'home-business',
    label: 'Home Business Overlay',
    service: `${city}/Land_Use_Planning/FeatureServer/4`,
    bylaw: section(zoning, 36, 'Zoning Bylaw 7850 § 1.5.1 · Schedule B'),
    review: 'Confirm the proposed home business and the applicable zone provisions.',
  },
  {
    id: OCP_LAND_USE_ID,
    label: 'OCP future land use',
    service: `${city}/Official_Community_Plan_2025/FeatureServer/53`,
    field: 'Land_Use',
    bylaw: section(ocp, 85, 'OCP Bylaw 9525 · Schedule 12'),
    designation: true,
  },
  {
    id: 'flood',
    label: 'Flood hazard',
    service: `${city}/Official_Community_Plan_2025/FeatureServer/51`,
    bylaw: section(ocp, 91, 'OCP Bylaw 9525 § 20.3.2 · flood hazard'),
    also: [section(ocp, 84, 'OCP Bylaw 9525 · Schedule 11')],
    review: 'Check the proposed work and the hazardous-condition exemptions in § 20.3.1.',
  },
  {
    id: 'wildfire',
    label: 'Wildfire hazard',
    service: `${city}/Official_Community_Plan_2025/FeatureServer/48`,
    bylaw: section(ocp, 92, 'OCP Bylaw 9525 § 20.3.4 · wildfire hazard'),
    also: [section(ocp, 84, 'OCP Bylaw 9525 · Schedule 11')],
    review: 'Check the proposed work and the hazardous-condition exemptions in § 20.3.1.',
  },
  {
    id: 'slopes',
    label: 'Significant slopes',
    service: `${city}/Official_Community_Plan_2025/FeatureServer/47`,
    bylaw: section(ocp, 91, 'OCP Bylaw 9525 § 20.3.3 · significant slopes'),
    also: [section(ocp, 84, 'OCP Bylaw 9525 · Schedule 11')],
    review: 'Check the proposed work, exemptions and whether site-specific slope information is needed.',
  },
  {
    id: 'groundwater',
    label: 'Groundwater protection',
    service: `${city}/Official_Community_Plan_2025/FeatureServer/50`,
    bylaw: section(ocp, 94, 'OCP Bylaw 9525 § 20.4.2 · groundwater'),
    also: [section(ocp, 84, 'OCP Bylaw 9525 · Schedule 11')],
    review: 'The designation also depends on whether a use listed in § 20.4.2 is proposed.',
  },
  {
    id: 'riparian',
    label: 'Riparian protection',
    service: `${city}/Official_Community_Plan_2025/FeatureServer/52`,
    bylaw: section(ocp, 94, 'OCP Bylaw 9525 § 20.4.3 · riparian protection'),
    also: [section(ocp, 84, 'OCP Bylaw 9525 · Schedule 11')],
    review: 'Check the activity, exemptions and any site-specific watercourse information.',
  },
  {
    id: 'servicing',
    label: 'Development servicing',
    service: `${city}/Administrative_Boundaries/FeatureServer/5`,
    field: 'Class',
    bylaw: section(servicing, 9, 'Servicing Bylaw 8618 §§ 7.1.1–7.1.3'),
    also: [section(servicing, 12, 'Servicing Bylaw 8618 · Schedule B')],
    review: 'Confirm the subdivision or development footprint and the works and services proposed.',
    designation: true,
  },
  {
    id: 'garbage',
    label: 'Garbage collection',
    service: `${city}/City_Services/FeatureServer/1`,
    field: 'Zone',
    bylaw: section(`${pdf}/2023-09/BL7661_CONSOLIDATED_2017-02-06_0.pdf`, 4, 'Garbage Bylaw 7661 §§ 4.3 and 5.1'),
    review: 'The collection layer is operational. Confirm Schedule A, the premises and any service exceptions.',
  },
  {
    id: 'dcc',
    label: 'Development cost charge areas',
    service: `${city}/Administrative_Boundaries/FeatureServer/4`,
    field: 'DCCArea',
    bylaw: section(`${pdf}/2023-06/BL7825_CONSOLIDATION_2010-09-13_0.pdf`, 4, 'DCC Bylaw 7825 § 4'),
    review:
      'The GIS features have blank bylaw identifiers. Confirm the applicable schedules and current rates with the City.',
  },
  {
    id: BIA_APPENDIX_ID,
    label: 'Downtown levy area · Appendix A estimate',
    bylaw: section(`${pdf}/2024-12/BL9507_ADOPTED.pdf`, 6, 'Business Improvement Area Bylaw 9507 · Appendix A'),
    also: [
      section(`${pdf}/2024-12/BL9507_ADOPTED.pdf`, 2, 'Bylaw 9507 §§ 1–2 · taxable property and term'),
      section(`${pdf}/2024-12/BL9507_ADOPTED.pdf`, 3, 'Bylaw 9507 § 4 · local service tax'),
    ],
    review:
      'The mapped boundary is traced from the adopted scan. Confirm class 5 or 6 status, exemptions, and the applicable tax roll.',
  },
  {
    id: BIA_LEGACY_ID,
    label: 'Downtown Business Improvement Area · City GIS',
    service: `${city}/Administrative_Boundaries/FeatureServer/3`,
    bylaw: section(`${pdf}/2024-12/BL9507_ADOPTED.pdf`, 2, 'Business Improvement Area Bylaw 9507 § 2.1'),
    also: [
      {
        label: 'City open data layer · references Bylaw 8165',
        url: 'https://www.arcgis.com/home/item.html?id=5ea83fec5d1c4a9a9986094381e3d784',
      },
    ],
    review:
      'The open data description still names Bylaw 8165. Check the adopted Bylaw 9507 Appendix A for the current levy boundary.',
  },
  {
    id: 'soil',
    label: 'Soil removal and deposit',
    service: `${city}/Administrative_Boundaries/FeatureServer/6`,
    bylaw: section(soil, 10, 'Soil Bylaw 9030 § 8 · Schedule A'),
    also: [section(soil, 4, 'Soil Bylaw 9030 § 3 · references OCP 8383'), LEGACY_OCP_REPEAL],
    review:
      'The published soil bylaw references schedules in the repealed OCP 8383. Confirm which maps govern this review.',
  },
]

export function historicalParcelLink(normalizedPid: string | null) {
  return normalizedPid === '028891830'
    ? {
        bylaw: section(`${pdf}/2023-04/BL8389_BYLAW-ADOPTED.PDF`, 3, 'Road Closure Bylaw 8389 · Schedule A'),
        note: 'The current parcel uses Plan EPP14218. The closure schedule shows the highway next to historical Plan 17462. Use the schedule geometry to locate the closed highway.',
      }
    : null
}
