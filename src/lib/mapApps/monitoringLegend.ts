/** The map's colour groups. Every source type belongs to exactly one; an unknown type is Other. */
export const ENMODS_CATEGORIES = [
  {
    id: 'surface',
    label: 'Surface water',
    color: '#2563eb',
    types: ['River, Stream, or Creek', 'Lake or Pond', 'Marine', 'Estuary', 'Ditch or Culvert', 'Detention Pond'],
  },
  {
    id: 'ground',
    label: 'Groundwater',
    color: '#0d9488',
    types: ['Well', 'Seepage or Seepage Pools', 'Infiltration Pond', 'Spring or Hot Spring'],
  },
  { id: 'air', label: 'Air', color: '#7c3aed', types: ['Stack', 'Air Quality', 'Open Burning'] },
  {
    id: 'discharge',
    label: 'Effluent and sewer',
    color: '#d97706',
    types: [
      'Outfall',
      'In-Plant',
      'Tile Field',
      'Irrigation Spray/Sludge',
      'Storm Sewer',
      'Septic Tank',
      'Combined Sewer',
    ],
  },
  {
    id: 'land',
    label: 'Land and waste',
    color: '#65a30d',
    types: ['Landfill', 'Land - Farm', 'Terrestrial', 'Storage'],
  },
  { id: 'other', label: 'Other or not stated', color: '#6b7280', types: [] },
] as const

export type EnmodsCategoryId = (typeof ENMODS_CATEGORIES)[number]['id']

const CATEGORY_INDEX_BY_TYPE = new Map<string, number>(
  ENMODS_CATEGORIES.flatMap((category, index) => category.types.map((type) => [type, index] as const)),
)
const OTHER_INDEX = ENMODS_CATEGORIES.length - 1

export function categoryIndex(type: string | undefined): number {
  return (type ? CATEGORY_INDEX_BY_TYPE.get(type) : undefined) ?? OTHER_INDEX
}
