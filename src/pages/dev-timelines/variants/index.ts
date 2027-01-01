import type { TimelineId } from '../catalogue'
import type { Kit } from '../kit'
import type { TimelineData } from '../useTimelineData'
import type { Variant } from './base'
import { EventLanes } from './eventLanes'
import { LoadedTrack, OpenYear } from './imagery'
import { DensityLens } from './lens'
import { SharedTimeline, WindowBrush, YearGrid } from './months'
import { NowLine } from './nowLine'
import { PullToRefine } from './pull'
import { SideRail } from './rail'
import { Ring } from './ring'
import { Ruler } from './ruler'
import { Shuttle } from './shuttle'
import { TwoDates } from './twoDates'

/** The scrubber of an id over its records; null when the records are another kind's. */
export function createVariant(kit: Kit, id: TimelineId, data: TimelineData): Variant | null {
  if (data.kind === 'year') {
    const { track } = data
    switch (id) {
      case 'original':
        return new Ruler(kit, track, false)
      case 'speed-gears':
        return new Ruler(kit, track, true)
      case 'focus-ring':
        return new Ring(kit, track, 'focus')
      case 'arc-dial':
        return new Ring(kit, track, 'arc')
      case 'twin-rings':
        return new Ring(kit, track, 'twin')
      case 'pull-to-refine':
        return new PullToRefine(kit, track)
      case 'density-lens':
        return new DensityLens(kit, track)
      case 'side-rail':
        return new SideRail(kit, track)
    }
  }
  if (data.kind === 'months') {
    const { record, shift } = data
    if (id === 'pgmaps-today') return new SharedTimeline(kit, record, shift)
    if (id === 'window-brush') return new WindowBrush(kit, record, shift)
    if (id === 'year-grid') return new YearGrid(kit, record, shift)
  }
  if (data.kind === 'imagery') return id === 'open-year' ? new OpenYear(kit) : new LoadedTrack(kit)
  if (data.kind === 'burn') return new TwoDates(kit, data.grid)
  if (data.kind === 'corridor') return new NowLine(kit, data.day)
  if (data.kind === 'drought') return new Shuttle(kit, data.reports, data.basins)
  if (data.kind === 'zoning') return new EventLanes(kit, data.rezonings, data.amendments)
  return null
}
