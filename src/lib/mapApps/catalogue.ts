/** One identity per destination, independent of icons, platform, and presentation order. */
export const MAP_APPS = [
  {
    id: 'explorer',
    title: 'Explorer',
    path: '/explorer',
    topic: 'Around town',
    summary: 'Combine local places, parks and transport',
  },
  {
    id: 'food',
    title: 'Food Safety',
    path: '/foodmap',
    topic: 'Around town',
    summary: 'Food inspection history and hazard ratings',
  },
  {
    id: 'parks',
    title: 'Parks & Trails',
    path: '/pgdata?tab=parks',
    topic: 'Around town',
    summary: 'Park boundaries, trail surfaces and amenities',
  },
  {
    id: 'transit',
    title: 'Transit',
    path: '/pgdata?tab=transit',
    topic: 'Around town',
    summary: 'Stops, shelters and scheduled routes',
  },
  {
    id: 'ev',
    title: 'EV Chargers',
    path: '/misc?tab=ev',
    topic: 'Around town',
    summary: 'Charging stations, ports and connectors',
  },
  {
    id: 'projects',
    title: 'Projects',
    path: '/projects',
    topic: 'Around town',
    summary: 'Map stories, research and index presets',
  },
  {
    id: 'air',
    title: 'Air Quality',
    path: '/airquality',
    topic: 'Environment',
    summary: 'Monitor locations and dated PM2.5 readings',
  },
  {
    id: 'heatShade',
    title: 'Heat & Shade',
    path: '/misc?tab=heatShade',
    topic: 'Environment',
    summary: 'Trees, forest areas and community facilities',
  },
  {
    id: 'water',
    title: 'Drinking water',
    path: '/misc?tab=water',
    topic: 'Environment',
    summary: 'Find a water system by name',
  },
  {
    id: 'flood',
    title: 'Flood',
    path: '/misc?tab=flood',
    topic: 'Environment',
    summary: 'River Forecast Centre stations and observations',
  },
  {
    id: 'drought',
    title: 'Drought',
    path: '/misc?tab=drought',
    topic: 'Environment',
    summary: 'Historical drought levels by basin',
  },
  {
    id: 'monitoring',
    title: 'Monitoring',
    path: '/monitoring',
    topic: 'Environment',
    summary: 'Sampling sites and field visits',
  },
  {
    id: 'canue',
    title: 'CANUE',
    path: '/misc',
    topic: 'Environment',
    summary: 'Environmental indicators by area and year',
  },
  {
    id: 'openLitterMap',
    title: 'Litter',
    path: '/misc?tab=openLitterMap',
    topic: 'Environment',
    summary: 'OpenLitterMap reports and pickups',
  },
  {
    id: 'census',
    title: 'Census',
    path: '/misc?tab=census',
    topic: 'Communities',
    summary: '2021 population, households and dwellings',
  },
  {
    id: 'crime',
    title: 'Property Crime',
    path: '/pgdata',
    topic: 'Communities',
    summary: 'Historical reports by category and community',
  },
  {
    id: 'walkability',
    title: 'Walkability',
    path: '/misc?tab=walkability',
    topic: 'Communities',
    summary: 'Walking infrastructure and access by community',
  },
  {
    id: 'network',
    title: 'Network coverage',
    path: '/misc?tab=network',
    topic: 'Communities',
    summary: 'Carrier infrastructure and reported coverage',
  },
  {
    id: 'icbc',
    title: 'ICBC crashes',
    path: '/misc?tab=icbc',
    topic: 'Communities',
    summary: 'Past collisions at mapped intersections',
  },
  {
    id: 'wars',
    title: 'WARS wildlife collisions',
    path: '/misc?tab=wars',
    topic: 'Communities',
    summary: 'Northern B.C. records by species and year',
  },
  {
    id: 'assessment',
    title: 'BC Assessment',
    path: '/bc-assessment',
    topic: 'Land',
    summary: 'Prince George properties and assessed values',
  },
  {
    id: 'parcelmap',
    title: 'ParcelMap',
    path: '/misc?tab=parcelmap',
    topic: 'Land',
    summary: 'Parcel identifiers and ownership categories',
  },
  {
    id: 'bcer',
    title: 'BCER wells',
    path: '/misc?tab=bcer',
    topic: 'Land',
    summary: 'Well locations, operators and formations',
  },
  {
    id: 'remediation',
    title: 'Remediation',
    path: '/misc?tab=remediation',
    topic: 'Land',
    summary: 'Provincial environmental registry sites',
  },
  {
    id: 'index',
    title: 'Index Lab',
    path: '/score-builder',
    topic: 'Labs',
    summary: 'Weight indicators and rank areas',
  },
  {
    id: 'density',
    title: 'Density Lab',
    path: '/density-lab',
    topic: 'Labs',
    summary: 'Compare a measure across regions',
  },
  {
    id: 'correlate',
    title: 'Correlation Lab',
    path: '/correlation-lab',
    topic: 'Labs',
    summary: 'Compare pairs of regional measures',
  },
] as const

export type MapApp = (typeof MAP_APPS)[number]
export type MapAppId = MapApp['id']
export const MAP_TOPICS = [...new Set(MAP_APPS.map((app) => app.topic))]
export function mapApp(id: MapAppId): MapApp {
  return MAP_APPS.find((app) => app.id === id)!
}

/** Recognise existing links, including the two implicit first tabs and Pages' trailing slash. */
export function appAtPath(pathname: string, search: string): MapApp | undefined {
  const path = pathname.replace(/\/+$/, '')
  if (path === '/parks') return mapApp('parks')
  if (path === '/census' || path === '/socioeconomic') return mapApp('census')
  if (path === '/misc' || path === '/pgdata') {
    const tab = new URLSearchParams(search).get('tab')
    return (
      MAP_APPS.find((app) => app.path.split('?')[0] === path && app.id === tab) ??
      MAP_APPS.find((app) => app.path === path)
    )
  }
  return MAP_APPS.find((app) => app.path === path)
}
