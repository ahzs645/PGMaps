import { foodApp } from './food-safety/definition'
const transitApp = {
  id: 'transit',
  tone: 'indigo',
  keywords: 'bus',
  tools: [
    { id: 'transit', title: 'Departures', summary: 'Stop schedules, routes and favourites', snapshot: 'transit' },
  ],
  title: 'Transit',
  path: '/pgdata?tab=transit',
  topic: 'Around town',
  summary: 'Stops, shelters and scheduled routes',
} as const
const parksApp = {
  id: 'parks',
  tone: 'green',
  keywords: 'park boundaries trail surfaces hiking cycling playground',
  tools: [
    {
      id: 'parks',
      title: 'Park guide',
      summary: 'Trail profiles, amenities and directions',
      preview: 'map',
      snapshot: 'parks',
    },
  ],
  title: 'Parks & Trails',
  path: '/pgdata?tab=parks',
  topic: 'Around town',
  summary: 'Parks, trails, and amenities',
} as const
/** One identity per destination, independent of icons, platform, and presentation order. */
export const MAP_APPS = [
  {
    id: 'explorer',
    tone: 'blue',
    tools: [...foodApp.tools, ...parksApp.tools, ...transitApp.tools],
    title: 'Explorer',
    path: '/explorer',
    topic: 'Around town',
    summary: 'Combine local places, parks and transport',
  },
  foodApp,
  parksApp,
  transitApp,
  {
    id: 'ev',
    tone: 'teal',
    keywords: 'electric car charging',
    tools: [{ id: 'chargers', title: 'Charger filters', summary: 'Choose connectors and charging levels' }],
    title: 'EV Chargers',
    path: '/misc?tab=ev',
    topic: 'Around town',
    summary: 'Charging stations, ports and connectors',
  },
  {
    id: 'projects',
    tone: 'rose',
    keywords: 'story maps',
    openResults: true,
    tools: [
      {
        id: 'stories',
        title: 'Project guide',
        summary: 'Read chapters, explore locations and save offline',
        preview: 'map',
        snapshot: 'projects',
      },
    ],
    title: 'Projects',
    path: '/projects',
    topic: 'Around town',
    summary: 'Map stories, research and index presets',
  },
  {
    id: 'air',
    tone: 'sky',
    keywords: 'air quality map pollution',
    tools: [
      {
        id: 'air',
        title: 'Station history',
        summary: 'Compare hourly and daily PM2.5',
        preview: 'chart',
        snapshot: 'air',
      },
    ],
    title: 'Air Quality',
    path: '/airquality',
    topic: 'Environment',
    summary: 'Monitor locations and dated PM2.5 readings',
  },
  {
    id: 'heatShade',
    tone: 'orange',
    title: 'Heat & Shade',
    path: '/misc?tab=heatShade',
    topic: 'Environment',
    summary: 'Trees, forest areas and community facilities',
  },
  {
    id: 'water',
    tone: 'blue',
    compactTitle: 'Water',
    title: 'Drinking water',
    path: '/misc?tab=water',
    topic: 'Environment',
    summary: 'Find a water system by name',
  },
  {
    id: 'flood',
    tone: 'indigo',
    title: 'Flood',
    path: '/misc?tab=flood',
    topic: 'Environment',
    summary: 'River Forecast Centre stations and observations',
  },
  {
    id: 'drought',
    tone: 'amber',
    tools: [{ id: 'drought', title: 'Basin history', summary: 'Compare levels by report date', preview: 'chart' }],
    title: 'Drought',
    path: '/misc?tab=drought',
    topic: 'Environment',
    summary: 'Historical drought levels by basin',
  },
  {
    id: 'monitoring',
    tone: 'teal',
    title: 'Monitoring',
    path: '/monitoring',
    topic: 'Environment',
    summary: 'Sampling sites and field visits',
  },
  {
    id: 'canue',
    tone: 'violet',
    keywords: 'air pollution exposure',
    tools: [
      { id: 'canue', title: 'Monthly air quality', summary: 'Explore PM2.5 and ozone across areas', preview: 'chart' },
    ],
    title: 'CANUE',
    path: '/misc',
    topic: 'Environment',
    summary: 'Environmental indicators by area and year',
  },
  {
    id: 'openLitterMap',
    tone: 'green',
    title: 'Litter',
    path: '/misc?tab=openLitterMap',
    topic: 'Environment',
    summary: 'OpenLitterMap reports and pickups',
  },
  {
    id: 'census',
    tone: 'blue',
    keywords: 'census data demographics',
    tools: [
      { id: 'census', title: 'Compare areas', summary: 'Age groups, households and dwellings', preview: 'chart' },
    ],
    title: 'Census',
    path: '/misc?tab=census',
    topic: 'Communities',
    summary: '2021 population, households and dwellings',
  },
  {
    id: 'crime',
    tone: 'rose',
    compactTitle: 'Crime',
    tools: [
      {
        id: 'crime',
        title: 'Report trends',
        summary: 'Filter by category and date range',
        preview: 'chart',
        snapshot: 'crime',
      },
    ],
    title: 'Property Crime',
    path: '/pgdata',
    topic: 'Communities',
    summary: 'Historical reports by category and community',
  },
  {
    id: 'walkability',
    tone: 'green',
    title: 'Walkability',
    path: '/misc?tab=walkability',
    topic: 'Communities',
    summary: 'Walking infrastructure and access by community',
  },
  {
    id: 'network',
    tone: 'violet',
    compactTitle: 'Network',
    keywords: 'cell towers',
    title: 'Network coverage',
    path: '/misc?tab=network',
    topic: 'Communities',
    summary: 'Carrier infrastructure and reported coverage',
  },
  {
    id: 'icbc',
    tone: 'orange',
    compactTitle: 'ICBC',
    title: 'ICBC crashes',
    path: '/misc?tab=icbc',
    topic: 'Communities',
    summary: 'Past collisions at mapped intersections',
  },
  {
    id: 'wars',
    tone: 'amber',
    compactTitle: 'WARS',
    title: 'WARS wildlife collisions',
    path: '/misc?tab=wars',
    topic: 'Communities',
    summary: 'Northern B.C. records by species and year',
  },
  {
    id: 'assessment',
    tone: 'indigo',
    compactTitle: 'Assessment',
    keywords: 'property values',
    title: 'BC Assessment',
    path: '/bc-assessment',
    topic: 'Land',
    summary: 'Prince George properties and assessed values',
  },
  {
    id: 'parcelmap',
    tone: 'teal',
    keywords: 'property boundaries',
    search: false,
    title: 'ParcelMap',
    path: '/misc?tab=parcelmap',
    topic: 'Land',
    summary: 'Parcel identifiers and ownership categories',
  },
  {
    id: 'bcer',
    tone: 'amber',
    compactTitle: 'BCER',
    title: 'BCER wells',
    path: '/misc?tab=bcer',
    topic: 'Land',
    summary: 'Well locations, operators and formations',
  },
  {
    id: 'remediation',
    tone: 'green',
    title: 'Remediation',
    path: '/misc?tab=remediation',
    topic: 'Land',
    summary: 'Provincial environmental registry sites',
  },
  {
    id: 'index',
    tone: 'violet',
    title: 'Index Lab',
    path: '/score-builder',
    topic: 'Labs',
    summary: 'Weight indicators and rank areas',
  },
  {
    id: 'density',
    tone: 'blue',
    title: 'Density Lab',
    path: '/density-lab',
    topic: 'Labs',
    summary: 'Compare a measure across regions',
  },
  {
    id: 'correlate',
    tone: 'indigo',
    title: 'Correlation Lab',
    path: '/correlation-lab',
    topic: 'Labs',
    summary: 'Compare pairs of regional measures',
  },
] as const

export type MapApp = (typeof MAP_APPS)[number]
export type MapTone = MapApp['tone']
export function mapLabel(app: MapApp) {
  return 'compactTitle' in app ? app.compactTitle : app.title
}
export type MapAppId = MapApp['id']
export const MAP_TOPICS = [...new Set(MAP_APPS.map((app) => app.topic))]
export function mapApp(id: MapAppId): MapApp {
  return MAP_APPS.find((app) => app.id === id)!
}

/** Recognise existing links, including the two implicit first tabs and Pages' trailing slash. */
export function appAtPath(pathname: string, search: string): MapApp | undefined {
  const path = pathname.replace(/\/+$/, '')
  if (path === '/parks') return mapApp('parks')
  if (/^\/projects\/[a-z0-9][a-z0-9_-]*$/.test(path)) return mapApp('projects')
  if (path === '/census' || path === '/socioeconomic') return mapApp('census')
  if (path === '/misc' || path === '/pgdata') {
    const tab = new URLSearchParams(search).get('tab')
    // The boundary explorer is web-only. A Field link here would open CANUE.
    if (path === '/misc' && tab === 'boundaries') return undefined
    return (
      MAP_APPS.find((app) => app.path.split('?')[0] === path && app.id === tab) ??
      MAP_APPS.find((app) => app.path === path)
    )
  }
  return MAP_APPS.find((app) => app.path === path)
}

export type ToolDefinition = Extract<MapApp, { tools: readonly unknown[] }>['tools'][number]
export type ToolId = ToolDefinition['id']
export type SnapshotKind = Extract<ToolDefinition, { snapshot: string }>['snapshot']

export function toolsFor(app: MapApp): readonly ToolDefinition[] {
  return 'tools' in app ? app.tools : []
}
export function supportsSnapshot(id: MapAppId, kind: SnapshotKind) {
  return toolsFor(mapApp(id)).some((t) => 'snapshot' in t && t.snapshot === kind)
}
export function searchable(app: MapApp) {
  return !('search' in app) || app.search
}
export function findMaps(query: string) {
  const term = query.trim().toLowerCase()
  return MAP_APPS.filter((app) =>
    [
      app.title,
      app.topic,
      app.summary,
      'keywords' in app ? app.keywords : '',
      ...toolsFor(app).flatMap((t) => [t.title, t.summary]),
    ].some((value) => value.toLowerCase().includes(term)),
  )
}
