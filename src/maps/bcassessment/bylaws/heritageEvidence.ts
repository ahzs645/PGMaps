import type { BylawLink } from './sources'

const city = 'https://www.princegeorge.ca'

export const HERITAGE_REGISTER: BylawLink = {
  label: 'City Heritage Register and Properties',
  url: `${city}/community-culture/heritage/heritage-register-properties`,
}

export const LEGACY_HERITAGE_AREAS: BylawLink = {
  label: 'Former OCP 8383 heritage areas',
  url: 'https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services/OpenData_OCPLanduse/FeatureServer/14',
}

const HISTORICAL_PIDS = new Set(['009523316', '009523243', '009535667', '012942154', '025016181', '008355126'])

const POST_OFFICE: BylawLink = {
  label: 'Federal Government Building · Statement of Significance',
  url: `${city}/sites/default/files/2022-06/Federal%20Government%20Building%20SOS.pdf#page=1`,
}
const LIQUOR_STORE: BylawLink = {
  label: 'Sixth Avenue Liquor Store · Statement of Significance',
  url: `${city}/sites/default/files/2022-06/Sixth%20Avenue%20Liquor%20Store%20SOS.pdf#page=1`,
}
const DESIGNATIONS: Readonly<Record<string, { description: string; link: BylawLink }>> = {
  '009523316': { description: 'Federal Government Building · Bylaw 5538 (1990)', link: POST_OFFICE },
  '009523243': { description: 'Federal Government Building · Bylaw 5538 (1990)', link: POST_OFFICE },
  '009535667': { description: 'Federal Government Building · Bylaw 5538 (1990)', link: POST_OFFICE },
  '025016181': { description: 'Sixth Avenue Liquor Store façades · Bylaw 4894 (1987)', link: LIQUOR_STORE },
}

export function heritageEvidence(pid: string | null) {
  if (!pid || !HISTORICAL_PIDS.has(pid)) return null
  return { historical: LEGACY_HERITAGE_AREAS, designation: DESIGNATIONS[pid] }
}
