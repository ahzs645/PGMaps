import type { Frame } from '../projects/sources'
import type { View } from '../offline/area'
import type { ToolSnapshot } from '../offline/toolSnapshots'
import type { ColourChoice } from '@/lib/mapApps/colours'
import type { ComponentType } from 'react'
import type { MapAppId } from '@/lib/mapApps/catalogue'
import type { Place } from '@/lib/mapApps/places'
import type { MapCamera } from '@/lib/mapApps/links'
import type { MapFilter } from '@/lib/mapApps/insights'
import { FoodSpinner } from './FoodSpinner'
import { Inspections, Canue, Census, BasinHistory } from './AreaTools'
import { Crime, Chargers } from './Filters'
import { Stories } from './Stories'
import { Parks } from './Parks'
import { Transit } from './Transit'
import { AirHistory } from './AirHistory'

/** Results follow all filters. Available rows ignore the tool filter, and places allow comparisons outside search. */
export type ToolProps = {
  colourChoice?: ColourChoice
  setMapChoice(choice?: ColourChoice): void
  places: Place[]
  available: Place[]
  results: Place[]
  selected?: Place
  filter?: MapFilter
  apply(filter?: MapFilter, list?: boolean): void
  isSaved(place: Place): boolean
  models?: Record<string, import('../projects/model').Edits>
  saveModel(slug: string, edits?: import('../projects/model').Edits): Promise<void>
  showProject(frame?: Frame): void
  currentView(): Promise<View> | undefined
  preview(camera: MapCamera): void
  href(place: Place): string
  center: MapCamera
  position?: { lng: number; lat: number }
  keep(snapshot: ToolSnapshot): void
  hasBasemap: boolean
  downloaded?: string
  inspect(place: Place): void
  locate(place: Place): void
  save(place: Place): void
}
export type MapTool = {
  id: string
  title: string
  summary: string
  icon: keyof typeof import('../components/native/RowIcon').ROW_ICONS
  shortcut?: Parameters<typeof import('../components/MapChrome').RoundButton>[0]['symbol']
  accepts?: (place: Place) => boolean
  preview?: 'chart' | 'map'
  Panel: ComponentType<ToolProps>
}
const spinner: MapTool = {
  id: 'food-spinner',
  title: 'Food spinner',
  summary: 'Spin to choose a place to eat',
  icon: 'dining',
  Panel: FoodSpinner,
}
const inspections: MapTool = {
  id: 'inspections',
  title: 'Inspections',
  summary: 'Compare restaurants and review findings',
  icon: 'compare',
  Panel: Inspections,
  preview: 'chart',
  accepts: (p) => p.layer === 'Food',
}
const parks: MapTool = {
  id: 'parks',
  title: 'Park guide',
  summary: 'Trail profiles, amenities and directions',
  icon: 'trail',
  Panel: Parks,
  preview: 'map',
  accepts: (p) => ['Parks', 'Trails', 'Amenities'].includes(p.layer),
}
const transit: MapTool = {
  id: 'transit',
  title: 'Departures',
  summary: 'Stop schedules, routes and favourites',
  icon: 'bus',
  Panel: Transit,
  accepts: (p) => !!(p.facts?.stop || p.facts?.route),
}
export const toolsByMode: Partial<Record<MapAppId, readonly MapTool[]>> = {
  food: [{ ...spinner, shortcut: 'dining' }, inspections],
  explorer: [spinner, inspections, parks, transit],
  parks: [parks],
  transit: [transit],
  canue: [
    {
      id: 'canue',
      title: 'Monthly air quality',
      summary: 'Explore PM2.5 and ozone across areas',
      icon: 'chart',
      Panel: Canue,
      preview: 'chart',
      accepts: (p) => !!p.facts?.air,
    },
  ],
  air: [
    {
      id: 'air',
      title: 'Station history',
      summary: 'Compare hourly and daily PM2.5',
      icon: 'chart',
      Panel: AirHistory,
      preview: 'chart',
      accepts: (p) => !!p.facts?.station,
    },
  ],
  drought: [
    {
      id: 'drought',
      title: 'Basin history',
      summary: 'Compare levels by report date',
      icon: 'chart',
      Panel: BasinHistory,
      preview: 'chart',
      accepts: (p) => !!p.facts?.drought,
    },
  ],
  census: [
    {
      id: 'census',
      title: 'Compare areas',
      summary: 'Age groups, households and dwellings',
      icon: 'compare',
      Panel: Census,
      preview: 'chart',
      accepts: (p) => !!p.facts?.census,
    },
  ],
  ev: [
    {
      id: 'chargers',
      title: 'Charger filters',
      summary: 'Choose connectors and charging levels',
      icon: 'filter',
      Panel: Chargers,
      accepts: (p) => !!p.facts?.charger,
    },
  ],
  crime: [
    {
      id: 'crime',
      title: 'Report trends',
      summary: 'Filter by category and date range',
      icon: 'chart',
      Panel: Crime,
      preview: 'chart',
      accepts: (p) => !!(p.facts?.day || p.facts?.trend),
    },
  ],
  projects: [
    {
      id: 'stories',
      title: 'Project guide',
      summary: 'Read chapters, explore locations and save offline',
      icon: 'story',
      Panel: Stories,
      accepts: (p) => !!(p.facts?.story || p.facts?.guide),
      preview: 'map',
    },
  ],
}
