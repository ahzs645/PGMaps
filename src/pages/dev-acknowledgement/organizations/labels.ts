import type { OrgFraming, OrgRecord, OrgSector } from './index'

export const sectorLabels: Record<OrgSector, string> = {
  municipality: 'Municipality',
  'regional-district': 'Regional district',
  university: 'University',
  college: 'College',
  institute: 'Institute',
  'school-district': 'School district',
  health: 'Health',
  library: 'Library',
  cultural: 'Cultural',
  'crown-agency': 'Crown agency',
  'non-profit': 'Non-profit',
}

export const framingLabels: Record<OrgFraming, string> = {
  single_specific: 'Names specific Nations',
  per_campus: 'Differs by site',
  regional: 'Region-wide',
  mixed: 'Region-wide and by site',
}

/** What kind of source the recorded wording is. */
export function statementLabel({ statementKind, statementBasis }: OrgRecord) {
  if (statementKind === 'not_found') return 'Not found'
  if (statementBasis === 'plan_text') return 'Text of a plan'
  if (statementBasis === 'draft') return 'Draft document'
  if (statementBasis === 'minutes') return 'Meeting minutes'
  if (statementKind === 'exact_statement') return 'Exact statement'
  if (statementKind === 'exact_excerpt') return 'Exact excerpt'
  return 'Source wording'
}
