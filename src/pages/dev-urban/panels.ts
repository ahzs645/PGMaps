import type { UrbanView } from './views'

const maps = ['plan', 'scan', 'landform'] as const
const all = [...maps, 'street'] as const

// Keys are stable URL values. Only recognised panels may be opened from a URL.
export const studioPanels = [
  { key: 'study', label: 'Study area', views: maps, terms: 'boundary select site' },
  { key: 'layers', label: 'Map layers', views: maps, terms: 'basemap satellite imagery street names' },
  {
    key: 'files',
    label: 'Project files',
    views: all,
    terms: 'save load import export JSON',
  },
  {
    key: 'corridor',
    label: 'Street on plan',
    views: ['plan'],
    terms: 'place profile corridor multiple streets apply pin segments',
  },
  {
    key: 'sun',
    label: 'Sun and shade',
    views: ['plan', 'scan'],
    terms: 'shadows solar daylight path sunrise sunset animation playback ground exposure',
  },
  {
    key: 'areas',
    label: 'Compare areas',
    views: ['scan'],
    terms: 'multiple polygons boundaries site context saved areas',
  },
  {
    key: 'growth',
    label: 'Building timeline',
    views: ['scan'],
    terms: 'building age year dates growth playback history',
  },
  { key: 'travel', label: 'Travel access', views: ['scan'], terms: 'cycling walking reachable' },
  { key: 'services', label: 'Nearby services', views: ['scan'], terms: 'shops schools transit stops' },
  { key: 'sightlines', label: 'Sightlines', views: ['scan'], terms: 'line of sight visibility' },
  { key: 'constraints', label: 'Site constraints', views: ['scan'], terms: 'flood hazard wildfire planning areas' },
  {
    key: 'zoning',
    label: 'Zoning check',
    views: ['scan'],
    terms: 'bylaw 7850 height limit density coverage floor area ratio legal findings report zone rules',
  },
  { key: 'utilities', label: 'Underground utilities', views: ['street'], terms: 'pipes' },
  { key: 'width', label: 'Width checks', views: ['street'], terms: 'allowance' },
  { key: 'lighting', label: 'Lighting', views: ['landform'], terms: 'hillshade azimuth' },
  { key: 'drainage', label: 'Drainage', views: ['landform'], terms: 'flow catchment basins outlets' },
] as const satisfies readonly { key: string; label: string; views: readonly UrbanView[]; terms: string }[]

export type PanelKey = (typeof studioPanels)[number]['key']

export function panelToggle(key: PanelKey) {
  return { 'data-studio-panel': key }
}

export function panelTarget(params: URLSearchParams) {
  const panel = studioPanels.find(({ key }) => key === params.get('tool'))
  const requested = params.get('view')
  if (!panel) return { view: requested, panel: undefined }
  return { view: panel.views.find((view) => view === requested) ?? panel.views[0], panel: panel.key }
}
