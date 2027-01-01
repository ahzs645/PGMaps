/**
 * The water tab's choices (`docs/state-atoms.md`, **A page hook's `useState` cluster**). Portable.
 *
 * What the water sidebar sets and its map layer, table, cards and report read: the boundaries shown
 * and their measure, the filters, the points shown and the selected facility. They are atoms of the
 * page's registry, so they last while another tab is open, as the hook's state did. `useWaterData`
 * still derives everything else from them and the files, and returns the same shape.
 */
import { Atom } from 'effect/reactivity'
import { DEFAULT_WATER_AREAS } from '../water/areas'
import type { WaterNoticeKind } from '../water/noticeKinds'
import {
  WATER_POINT_CATEGORIES,
  type WaterBoundaryLevel,
  type WaterBoundaryMetric,
  type WaterBoundarySource,
  type WaterLayerMode,
  type WaterPointCategory,
  type WaterSampleKindFilter,
} from '../water/types'

const choice = <A>(name: string, initial: A) =>
  Atom.make<A>(initial).pipe(Atom.keepAlive, Atom.withLabel(`pgdata:water-${name}`))

export const waterBoundarySourceAtom = choice<WaterBoundarySource>('boundary-source', DEFAULT_WATER_AREAS.source)
export const waterBoundaryLevelAtom = choice<WaterBoundaryLevel>('boundary-level', DEFAULT_WATER_AREAS.level)
export const waterShowBoundariesAtom = choice('show-boundaries', DEFAULT_WATER_AREAS.shown)
export const waterBoundaryMetricAtom = choice<WaterBoundaryMetric>('boundary-metric', 'facilities')
export const waterSelectedBoundaryAtom = choice<string | null>('selected-boundary', null)
export const waterLayerModeAtom = choice<WaterLayerMode>('layer-mode', 'facilities')
/** What the boundaries show in each view, and so what a link that names the view opens on. */
export const WATER_VIEW_METRIC: Record<WaterLayerMode, WaterBoundaryMetric> = {
  facilities: 'facilities',
  samples: 'sampleRows',
  notices: 'activeNotices',
}
/** `null` is every rating: the list is known only once the facilities are read. */
export const waterHazardRatingsAtom = choice<string[] | null>('hazard-ratings', null)
export const waterFacilityTypesAtom = choice<string[] | null>('facility-types', null)
export const waterNoticeKindsAtom = choice<WaterNoticeKind[] | null>('notice-kinds', null)
export const waterSampleKindAtom = choice<WaterSampleKindFilter>('sample-kind', 'all')
export const waterSampleParameterAtom = choice('sample-parameter', 'all')
export const waterShowPointsAtom = choice('show-points', true)
export const waterPointCategoriesAtom = choice<WaterPointCategory[]>('point-categories', WATER_POINT_CATEGORIES)
export const waterShowHeatmapAtom = choice('show-heatmap', false)
export const waterShowReportAtom = choice('show-report', false)

const selectedFacilityIdAtom = choice<string | null>('selected-facility-id', null)

/**
 * The selected facility. Selecting one clears the selected boundary; clearing it closes the
 * facility's report.
 */
export const waterSelectedFacilityAtom = Atom.writable(
  (get) => get(selectedFacilityIdAtom),
  (ctx, facilityId: string | null) => {
    if (facilityId) ctx.set(waterSelectedBoundaryAtom, null)
    ctx.set(selectedFacilityIdAtom, facilityId)
    if (!facilityId) ctx.set(waterShowReportAtom, false)
  },
).pipe(Atom.keepAlive, Atom.withLabel('pgdata:water-selected-facility'))
