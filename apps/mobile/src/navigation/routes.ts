import type { SavedPlace } from '@/lib/mapApps/places'
import type { RecordTarget } from '../components/RecordSheet'
import type { Tab } from '../components/native/MapNavigation.types'

export type Panel =
  | 'maps'
  | 'search'
  | 'mapSearch'
  | 'saved'
  | 'results'
  | 'table'
  | 'matches'
  | 'detail'
  | 'download'
  | 'downloads'
  | 'legend'
  | 'tool'
export type FieldSheet = 'add' | 'layers' | 'packs' | 'observations' | 'measure'
export type PageName = 'results' | 'mapSearch' | 'downloads' | 'downloadInfo' | 'favourite'
type FieldRoute = { kind: 'field'; sheet: FieldSheet }
type MapRoute = {
  kind: 'map'
  panel: Panel
  previous?: MapRoute | FieldRoute
  downloadId?: string
  favourite?: SavedPlace
}
export type Route = MapRoute | FieldRoute | { kind: 'record'; target: RecordTarget }

export interface PageHistory {
  root: 'map' | 'maps' | 'saved' | 'search'
  path: PageName[]
}

function pageName(route: MapRoute, onlineCatalogue: boolean): PageName | undefined {
  if (route.favourite) return 'favourite'
  if (route.downloadId) return 'downloadInfo'
  const { panel } = route
  if (panel === 'downloads' || panel === 'mapSearch' || (panel === 'results' && onlineCatalogue)) return panel
}

function library(panel: Panel) {
  return panel === 'maps' || panel === 'search' || panel === 'saved'
}

// Project only the visible full-screen part of the route chain into the native
// stack. A map or sheet underneath it is never an invented catalogue page.
export function pageHistory(route: MapRoute | undefined, onlineCatalogue: boolean): PageHistory | undefined {
  const path: PageName[] = []
  let current: Route | undefined = route
  while (current?.kind === 'map') {
    const name = pageName(current, onlineCatalogue)
    if (name) path.unshift(name)
    else if (library(current.panel)) return { root: current.panel, path }
    else break
    current = current.previous
  }
  if (path.length) return { root: 'map', path }
}

export function selectedTab(history: PageHistory | undefined, inField: boolean): Tab {
  const root = history?.root
  return root === 'maps' || root === 'saved' ? root : inField ? 'field' : 'explore'
}

export type NavigationEvent =
  | Route
  | { kind: 'popPage'; from: MapRoute; depth: number }
  | { kind: 'back'; from: Route }
  | { kind: 'showDownload'; id: string }
  | { kind: 'showFavourite'; item: SavedPlace }
  | { kind: 'dismiss'; owner: Route['kind']; sheet?: FieldSheet }

// A sheet can temporarily replace a page. Keep its search and layer selection
// for as long as that page is still in the return path.
export function pageContext(route: MapRoute | undefined) {
  let maps = false,
    search = false
  let favourite: SavedPlace | undefined
  for (let node: MapRoute | FieldRoute | undefined = route; node?.kind === 'map'; node = node.previous) {
    if (node.panel === 'maps') maps = true
    if (node.panel === 'search' || node.panel === 'mapSearch') search = true
    if (node.favourite) favourite = node.favourite
  }
  return { maps, search, favourite }
}

export function returnLabel(route: MapRoute | undefined) {
  if (!route || (route.panel !== 'tool' && route.panel !== 'detail')) return
  const parent = route.previous
  if (parent?.kind !== 'map') return
  switch (parent.panel) {
    case 'detail':
      return 'Details'
    case 'matches':
      return 'Matches'
    case 'legend':
      return 'Legend'
    case 'table':
      return 'Table'
    case 'search':
    case 'mapSearch':
      return 'Search'
    case 'maps':
      return 'Maps'
    case 'saved':
      return 'Saved'
    case 'results':
      return 'Results'
  }
}

function parentFor(route: MapRoute | FieldRoute | null, panel: Panel) {
  if (!route || library(panel)) return
  if (route.kind === 'field') return panel === 'downloads' ? route : undefined
  if (panel === 'download') return route
  if (panel === 'downloads') {
    const source = route.panel === 'download' ? route.previous : route
    if (source?.kind === 'map' && (library(source.panel) || source.panel === 'mapSearch')) return source
    return
  }
  if (library(route.panel) || route.panel === 'mapSearch') return route
  // Tools opened from a feature return to it. A feature opened from a table
  // or list returns to that source, including when another tool was on top.
  if (panel === 'tool' && ['results', 'legend', 'detail', 'table', 'matches'].includes(route.panel)) return route
  if (panel === 'detail' && ['results', 'table', 'matches'].includes(route.panel)) return route
  if (panel === 'matches' && route.panel === 'table') return route
  if ((panel === 'table' || panel === 'legend') && route.panel === 'results') return route
}

// A native dismissal can finish after a new page, sheet or even a new visit to
// the same screen. Only the exact visit that initiated Back can complete it.
export function transition(route: Route | null, action: NavigationEvent): Route | null {
  if (action.kind === 'back') return route === action.from && route.kind === 'map' ? (route.previous ?? null) : route
  if (action.kind === 'popPage') {
    if (route !== action.from) return route
    const history = pageHistory(action.from, true)
    if (!history || !Number.isInteger(action.depth) || action.depth < 0 || action.depth >= history.path.length)
      return route
    let target: Route | null = action.from
    for (let i = history.path.length; i > action.depth; i--)
      target = target?.kind === 'map' ? (target.previous ?? null) : null
    return target
  }
  if (action.kind === 'dismiss') {
    if (route?.kind === 'field' && action.sheet) return route.sheet === action.sheet ? null : route
    return route?.kind === action.owner ? null : route
  }
  if (route?.kind === 'record') return route
  if (action.kind === 'showDownload')
    return route?.kind === 'map' && route.panel === 'downloads' && !route.downloadId && action.id
      ? { kind: 'map', panel: 'downloads', downloadId: action.id, previous: route }
      : route
  if (action.kind === 'showFavourite')
    return route?.kind === 'map' && route.panel === 'saved' && !route.favourite
      ? { kind: 'map', panel: 'saved', favourite: action.item, previous: route }
      : route
  if (action.kind !== 'map' || action.previous || library(action.panel)) return action

  // Explicit actions such as Table, Results and resuming Downloads can point
  // to an existing ancestor. Reuse it rather than creating navigation cycles.
  for (let parent = route; parent?.kind === 'map'; parent = parent.previous ?? null) {
    if (parent.panel === action.panel && !parent.downloadId) return parent
  }
  const previous = parentFor(route, action.panel)
  return previous ? { ...action, previous } : action
}
