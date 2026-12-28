import { MapPinned } from 'lucide-react'
import { mapLink } from '@/components/map/mini-apps/mapPresentation'
import type { SectionTab } from '@/components/layout/SectionTabsBar'

export type MiscDataTab =
  | 'heatShade'
  | 'canue'
  | 'census'
  | 'boundaries'
  | 'network'
  | 'ev'
  | 'icbc'
  | 'wars'
  | 'openLitterMap'
  | 'walkability'
  | 'water'
  | 'flood'
  | 'drought'
  | 'bcer'
  | 'remediation'
  | 'parcelmap'

export const MISC_TABS: Array<SectionTab<MiscDataTab> & { path: string }> = [
  mapLink('heatShade', 'Shade'),
  mapLink('canue'),
  mapLink('census'),
  { id: 'boundaries', path: '/misc?tab=boundaries', label: 'Boundaries', icon: MapPinned },
  mapLink('network'),
  mapLink('ev'),
  mapLink('icbc'),
  mapLink('wars'),
  mapLink('openLitterMap'),
  mapLink('walkability'),
  mapLink('water'),
  mapLink('flood'),
  mapLink('drought'),
  mapLink('bcer'),
  mapLink('remediation'),
  mapLink('parcelmap'),
]

export const MISC_LEGEND_TITLES: Record<MiscDataTab, string> = {
  heatShade: 'Heat & Shade Layers',
  canue: 'CANUE Layer',
  census: 'Census',
  boundaries: 'Boundaries',
  network: 'Network coverage',
  ev: 'EV Map Layers',
  icbc: 'ICBC Layer',
  wars: 'WARS Layer',
  openLitterMap: 'OpenLitterMap',
  walkability: 'Walkability Layer',
  water: 'Drinking water',
  flood: 'RFC flood context',
  drought: 'Drought Layer',
  bcer: 'BCER Wells',
  remediation: 'Remediation sites',
  parcelmap: 'ParcelMap candidates',
}

export function parseMiscDataTab(tab: string | null): MiscDataTab {
  return MISC_TABS.some((entry) => entry.id === tab) ? (tab as MiscDataTab) : 'canue'
}
