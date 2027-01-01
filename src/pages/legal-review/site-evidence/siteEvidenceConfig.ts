export const PILOT_SCENARIO = 'fish-culvert'
export const PILOT_SITE_ID = 'pgmaps:fish-culvert'
export const PILOT_BOUNDARY = 'sha256:e7f0e0fbe88537516f8729075c7427531ec70af851fe2c5a3854506d6d50732c'

export const MAPPED_AREA = { id: '5953023', name: 'Prince George' }
export const CENSUS_LAYER = {
  id: 'statcan-csd',
  version: 'lcsd000b26a_e',
  asOf: '2026-01-01',
  publisherUrl: 'https://www150.statcan.gc.ca/n1/pub/92-160-g/92-160-g2026001-eng.htm',
  attribution:
    'Adapted from Statistics Canada, 2026 Census Cartographic Boundary Files, geographic reference date January 1, 2026. This does not constitute an endorsement by Statistics Canada of this product.',
}

export const MAX_SITE_ID_LENGTH = 160

export function validSiteId(value: string) {
  const id = value.trim()
  return /^[a-z\d][a-z\d:_.-]*$/i.test(id) && id.length <= MAX_SITE_ID_LENGTH
}
