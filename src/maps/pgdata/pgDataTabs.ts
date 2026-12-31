import { mapLink } from '@/components/map/mini-apps/mapPresentation'
import type { SectionTab } from '@/components/layout/SectionTabsBar'

export type PGDataTab = 'crime' | 'parks' | 'transit'

export const PG_DATA_TABS: Array<SectionTab<PGDataTab>> = [
  mapLink('crime'),
  mapLink('parks', 'Parks'),
  mapLink('transit'),
]

export function parsePgDataTab(value: string | null): PGDataTab {
  return PG_DATA_TABS.some((entry) => entry.id === value) ? (value as PGDataTab) : 'crime'
}
