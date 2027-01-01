/**
 * The stand map (`docs/lidar-viewer.md`, **Stand map**): the LiDAR pages over tile 093G086 that share one map. Each
 * view is a page of its own, with its address and side panel; the map and the layers turned on in its list stay.
 */
import { LIDAR_TOOLS, type LidarToolId } from '../workspaceTools'

const STAND_IDS = ['stand', 'canopy', 'trees', 'forestry', 'species', 'buildings', 'transects'] as const
export type StandViewId = (typeof STAND_IDS)[number]

export const isStandView = (id: string | undefined): id is StandViewId =>
  (STAND_IDS as readonly (string | undefined)[]).includes(id)

const named = (id: StandViewId) => LIDAR_TOOLS.find((tool) => tool.id === id)!
export const STAND_TOOL = named('stand')
/** The overview first, then the six analysis pages, by the names they have always had. */
export const STAND_VIEWS = STAND_IDS.map((id) => ({
  ...named(id),
  label: id === 'stand' ? 'Overview' : named(id).title,
}))

/** One entry for the whole stand map: where a list of tools shows one of its views, it shows this. */
export const toolEntry = (id: LidarToolId): LidarToolId => (isStandView(id) ? 'stand' : id)
/** The tools as a person chooses between them: the stand map's own views are chosen inside it. */
export const TOOL_ENTRIES = LIDAR_TOOLS.filter((tool) => toolEntry(tool.id) === tool.id)
