import type { SmokeSource } from './air/smokeArchives'
import type { HazardId, HazardStatuses } from './hazards/catalog'

type Category = 'Forecast' | 'Observed' | 'Guidance' | 'Analysis' | 'Archive'

// Latest is a collection of independent layers. Its label describes the
// products actually drawn, not the time a network request was received.
const category: Record<HazardId, Category> = {
  'warnings-ca': 'Guidance',
  'warnings-us': 'Guidance',
  'warnings-no': 'Guidance',
  fronts: 'Forecast',
  hurricanes: 'Guidance',
  'tropical-axes': 'Analysis',
  wildfires: 'Observed',
  'fire-perimeters': 'Observed',
  'fire-danger': 'Archive',
  hotspots: 'Observed',
  earthquakes: 'Observed',
}

type Visible = {
  forecast: boolean
  observations: boolean
  stations: boolean
  smoke: SmokeSource | null
  region: boolean
  hazards: HazardStatuses
}

export function latestSummary({ forecast, observations, stations, smoke, region, hazards }: Visible) {
  const kinds = new Set<Category>()
  if (forecast) kinds.add('Forecast')
  if (observations) kinds.add('Observed')
  if (stations || smoke) kinds.add('Archive')
  const archives: string[] = []
  if (stations) archives.push('Station')
  for (const id of Object.keys(hazards) as HazardId[]) {
    const feed = hazards[id]
    if (!feed || !feed.count || (feed.state !== 'ready' && feed.state !== 'stale')) continue
    kinds.add(category[id])
    if (id === 'fire-danger') archives.push('Fire danger')
  }
  if (smoke) archives.push(smoke === 'native' ? 'PM2.5' : 'Smoke')
  const badge = kinds.size > 1 ? 'Mixed' : kinds.size ? [...kinds][0] : region ? 'Region' : 'No data'
  const titles = {
    Archive: archives.join(' + ') + ' archive',
    Forecast: 'Latest forecast',
    Observed: 'Latest available',
    Guidance: 'Official guidance',
    Analysis: 'Latest analysis',
    Region: 'ENSO reference area',
    Mixed: 'Multiple sources',
    'No data': 'No active data',
  }
  return { badge, archive: kinds.has('Archive'), title: titles[badge] }
}
