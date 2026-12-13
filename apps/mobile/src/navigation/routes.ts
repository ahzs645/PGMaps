import type { RecordTarget } from '../components/RecordSheet'
import type { Tab } from '../components/native/MapNavigation.types'

export type Panel = 'maps' | 'saved' | 'results' | 'table' | 'detail' | 'download' | 'downloads' | 'legend' | 'tool'
export type FieldSheet = 'add' | 'layers' | 'packs' | 'observations' | 'measure'
export type Route =
  | { kind: 'map'; panel: Panel }
  | { kind: 'field'; sheet: FieldSheet }
  | { kind: 'record'; target: RecordTarget }
export type NavigationEvent = Route | { kind: 'dismiss'; owner: Route['kind']; sheet?: FieldSheet }

// A delayed native dismissal belongs to the sheet that sent it, never to an editor
// opened from that sheet. Only one native presentation can be active at a time.
export function transition(route: Route | null, action: NavigationEvent): Route | null {
  if (action.kind === 'dismiss') {
    if (route?.kind === 'field' && action.sheet && action.sheet !== route.sheet) return route
    return route?.kind === action.owner ? null : route
  }
  if (route?.kind === 'record') return route
  return action
}
export function selectedTab(panel: Panel | null, inField: boolean): Tab {
  return panel === 'maps' || panel === 'saved' ? panel : inField ? 'field' : 'explore'
}
