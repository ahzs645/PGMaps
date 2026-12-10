import type { GroundLayer } from '@/lib/legal/groundInstruments'

/** The Province publishes regional and major mine boundaries separately. Both inventories are incomplete. */
export const minePermitLayers: GroundLayer[] = [
  {
    id: 'regional-mine-permits',
    title: 'Regional permitted mine areas (Notice of Work)',
    typeName: 'pub:WHSE_MINERAL_TENURE.HSP_NOTICE_OF_WORK_PA_POLY_SV',
    geometryField: 'SHAPE',
    geometry: 'area',
    key: 'OBJECTID',
    catalogue: 'https://catalogue.data.gov.bc.ca/dataset/c728435d-410e-42f9-81d5-95978c90e44a',
    fields: [
      'OBJECTID',
      'NOW_NUMBER',
      'PERMIT_NO',
      'MINE_NUMBER',
      'NOW_APPLICATION_TYPE_DESC',
      'PERMIT_STATUS_CODE_DESC',
      'AMENDMENT_ISSUE_DATE',
      'AMENDMENT_AUTH_END_DATE',
    ],
    feature: {
      id: { label: 'Permit', fields: ['PERMIT_NO'], fallback: 'OBJECTID' },
      name: ['NOW_APPLICATION_TYPE_DESC'],
      details: [
        { label: 'Notice of Work', field: 'NOW_NUMBER' },
        { label: 'Published permit status', field: 'PERMIT_STATUS_CODE_DESC' },
        { label: 'Amendment issued', field: 'AMENDMENT_ISSUE_DATE', date: true },
        { label: 'Amendment authorization end', field: 'AMENDMENT_AUTH_END_DATE', date: true },
      ],
      identifiers: [
        { label: 'Permit', field: 'PERMIT_NO' },
        { label: 'Notice of Work', field: 'NOW_NUMBER' },
        { label: 'Mine', field: 'MINE_NUMBER' },
      ],
    },
    date: { field: 'AMENDMENT_ISSUE_DATE', label: 'Amendment issued' },
    context:
      'Published Notice of Work boundaries identify permit files to obtain. The regional inventory is incomplete and suppresses the status of closed permits.',
  },
  {
    id: 'major-mine-permits',
    title: 'Major permitted mine areas',
    typeName: 'pub:WHSE_MINERAL_TENURE.HSP_MJR_MINES_PERMTTD_AREAS_SP',
    geometryField: 'SHAPE',
    geometry: 'area',
    key: 'HSP_MMPA_SYSID',
    catalogue: 'https://catalogue.data.gov.bc.ca/dataset/01e8a35e-35e3-4b48-93a7-b0d7c9705b62',
    // Access Only. The footprint read retains a factual file reference and its computed overlap.
    fields: ['HSP_MMPA_SYSID', 'PERMIT_NO'],
    feature: {
      id: { label: 'Permit', fields: ['PERMIT_NO'], fallback: 'HSP_MMPA_SYSID' },
      name: [],
      unnamed: 'Published major mine area',
      details: [],
      identifiers: [{ label: 'Permit', field: 'PERMIT_NO' }],
    },
    date: null,
    context:
      'Published major-mine boundaries identify possible overlapping authorizations. Additional sites are added as boundaries are reviewed and approved.',
  },
]
