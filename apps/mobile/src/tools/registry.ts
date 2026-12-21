import type { StoryMove } from '@/lib/mapApps/storyNavigation'
import type { Frame } from '../projects/sources'
import type { View } from '../offline/area'
import type { ToolSnapshot } from '../offline/toolSnapshots'
import type { ColourChoice } from '@/lib/mapApps/colours'
import type { ComponentType, ReactNode } from 'react'
import { toolsFor, type ToolId, type MapApp } from '@/lib/mapApps/catalogue'
import type { Place } from '@/lib/mapApps/places'
import type { MapCamera, StoryLocation } from '@/lib/mapApps/links'
import type { MapFilter } from '@/lib/mapApps/insights'
import type { WheelSound } from '@/lib/mapApps/wheel'
import { FoodSpinner } from '../features/explore/food-safety/FoodSpinner'
import { Inspections, Canue, Census, BasinHistory } from './AreaTools'
import { Crime, Chargers } from './Filters'
import { Stories } from './Stories'
import { Parks } from './Parks'
import { Transit } from './Transit'
import { AirHistory } from './AirHistory'

/** Results follow all filters. Available rows ignore the tool filter, and places allow comparisons outside search. */
export type ToolProps = {
  crime?: import('../maps/datasets').Dataset['crime']
  returnToResults(): void
  storyTools?: ReactNode
  storyActions?: { close(): void; share(): void }
  storyLinkRef?: React.RefObject<(() => string | undefined) | null>
  reading?: StoryLocation
  reader?: ReturnType<typeof import('../maps/useMapPresentation').useMapPresentation>['reader']
  wheelSound?: WheelSound
  saveWheelSound(sound: WheelSound): Promise<void>
  colourChoice?: ColourChoice
  setMapChoice(choice?: ColourChoice): void
  places: Place[]
  available: Place[]
  results: Place[]
  selected?: Place
  datasets?: string
  filter?: MapFilter
  apply(filter?: MapFilter, list?: boolean): void
  isSaved(place: Place): boolean
  models?: Record<string, import('../projects/model').Edits>
  saveModel(slug: string, edits?: import('../projects/model').Edits): Promise<void>
  showProject(frame?: Frame): void
  observeProjectPan?(receive: (view: View, moving: boolean) => void): () => void
  currentView(): Promise<View> | undefined
  captureMap(): Promise<{ uri: string; attribution: string; project?: Frame }>
  preview(camera: MapCamera & StoryMove): void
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
  id: ToolId
  title: string
  summary: string
  icon: keyof typeof import('../components/native/RowIcon').ROW_ICONS
  shortcut?: Parameters<typeof import('../components/MapChrome').RoundButton>[0]['symbol']
  accepts?: (place: Place) => boolean
  preview?: 'chart' | 'map'
  Panel: ComponentType<ToolProps>
}
// Presentation bindings are native only. The shared definitions own membership,
// ordering, preview style, tool labels and compatible offline snapshots.
type Binding = Pick<MapTool, 'icon' | 'Panel' | 'accepts' | 'shortcut'>
const bindings: Record<ToolId, Binding> = {
  'food-spinner': { icon: 'dining', Panel: FoodSpinner, shortcut: 'dining' },
  inspections: { icon: 'compare', Panel: Inspections, accepts: (p) => p.layer === 'Food' },
  parks: { icon: 'trail', Panel: Parks, accepts: (p) => ['Parks', 'Trails', 'Amenities'].includes(p.layer) },
  transit: { icon: 'bus', Panel: Transit, accepts: (p) => !!(p.facts?.stop || p.facts?.route) },
  canue: { icon: 'chart', Panel: Canue, accepts: (p) => !!p.facts?.air },
  air: { icon: 'chart', Panel: AirHistory, accepts: (p) => !!p.facts?.station },
  drought: { icon: 'chart', Panel: BasinHistory, accepts: (p) => !!p.facts?.drought },
  census: { icon: 'compare', Panel: Census, accepts: (p) => !!p.facts?.census },
  chargers: { icon: 'filter', Panel: Chargers, accepts: (p) => !!p.facts?.charger },
  crime: { icon: 'chart', Panel: Crime, accepts: (p) => !!(p.facts?.day || p.facts?.trend) },
  stories: { icon: 'story', Panel: Stories, accepts: (p) => !!(p.facts?.story || p.facts?.guide) },
}
export function nativeTools(app: MapApp): readonly MapTool[] | undefined {
  const tools = toolsFor(app)
  if (!tools.length) return
  return tools.map((tool) => {
    const { shortcut, ...binding } = bindings[tool.id]
    return { ...tool, ...binding, shortcut: 'shortcut' in tool && app.id === tool.shortcut ? shortcut : undefined }
  })
}
