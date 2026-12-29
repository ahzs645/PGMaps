import type { ReactNode } from 'react'
import type { Campus } from '../campus'
import type { CampusStats } from '../campusStatsTypes'
import type { RoomTint } from '../campusStatsView'
import type { Storey } from '../mapFloors'
import type { LiveBuilding } from './buildings'
import type { Story } from './scenario'
import type { IndoorLegendEntry } from '../presentation'
import type { RoomLabel } from '../roomLabels'
import type { LiveNetwork } from '../state/live'
import type { LiveHeat, LivePress, LookAt } from './LiveMap'
import type { LivePicture } from './livePaint'
import type { Minutes } from './simulate'
import type { LiveView } from './liveCamera'

/** What every mode is given. */
export interface LiveContext {
  /** Whether this is the mode on show. The others keep what was chosen in them and draw nothing. */
  active: boolean
  campus: Campus
  stats: CampusStats
  network: LiveNetwork
  building: LiveBuilding
  /** The made-up day. */
  story: Story
  floor: Storey
  view: LiveView
  dark: boolean
  /** The time of day on the page, which is not the real one. */
  at: Minutes
  show: (floor: Storey) => void
  lookAt: (look: Omit<LookAt, 'id'>) => void
}
/** What a mode puts on the map and in the sidebar. */
export interface LiveMode {
  panel: ReactNode
  picture: LivePicture
  tint?: RoomTint
  heat?: LiveHeat
  named?: ReadonlyMap<string, RoomLabel>
  legend: { title: string; entries: IndoorLegendEntry[] }
  moving?: () => LivePicture
  running?: boolean
  /** A floor it wants on show, while it follows someone. */
  floor?: Storey
  /** The person chose a floor themselves. */
  onFloor?: () => void
  onPress: (press: LivePress) => void
  /** A press puts something down, so it goes through the marks to the floor under them. */
  placing?: boolean
}
export const nothing: LivePicture = {}
