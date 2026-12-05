/**
 * The order the 3D point cloud's octree nodes are loaded in. maplibre-gl-lidar ranks a node by its
 * distance from the view's centre with depth worth almost nothing (−depth × 1e-4), so the budget
 * went to fine nodes round the centre and the coarse levels that cover the rest of the view never
 * loaded: at zoom 17 the 750,000 points were all depths 3 and 4, and the points stopped at a hard
 * edge. Here the levels up to the view's target depth load first, coarse to fine, each centre
 * first, so the whole view has points; the finer levels then refine round the centre as before.
 * No DOM or network access.
 */

/** What the ranking reads of a node and a view, as maplibre-gl-lidar's streaming loaders hold them. */
export interface RankedNode {
  keyArray: number[]
  boundsWgs84: { minX: number; minY: number; maxX: number; maxY: number }
  priority?: number
}
export interface RankedView {
  center: [number, number]
  targetDepth: number
}

/** Larger than any distance in degrees, so a level always outranks the next. */
const LEVEL_STEP = 1000

/** Lower loads first: coverage levels by depth, then the refinement levels by distance alone. */
export function coarseFirstPriority(node: RankedNode, view: RankedView) {
  const depth = node.keyArray[0]
  const b = node.boundsWgs84
  const distance = Math.hypot((b.minX + b.maxX) / 2 - view.center[0], (b.minY + b.maxY) / 2 - view.center[1])
  const tier = Math.min(depth, view.targetDepth + 1)
  return tier * LEVEL_STEP + distance - depth * 1e-4
}

/** The parts of a streaming loader the order replaces. */
export interface OrderedLoader {
  selectNodesForViewport(view: RankedView): Promise<RankedNode[]>
  pruneQueueForViewport(view: RankedView): void
  _loadingQueue: RankedNode[]
}

const ordered = new WeakSet<object>()

/**
 * Makes one loader rank coarse first. Only the 3D view's own loaders are changed: tree isolation
 * reads a crown with a loader of its own whose centre-first order keeps the crown's fine nodes.
 */
export function orderCoarseFirst(loader: OrderedLoader) {
  if (ordered.has(loader)) return
  ordered.add(loader)
  const select = loader.selectNodesForViewport.bind(loader)
  const prune = loader.pruneQueueForViewport.bind(loader)
  const rank = (nodes: RankedNode[], view: RankedView) => {
    for (const node of nodes) node.priority = coarseFirstPriority(node, view)
    return nodes.sort((a, b) => a.priority! - b.priority!)
  }
  loader.selectNodesForViewport = async (view) => rank(await select(view), view)
  loader.pruneQueueForViewport = (view) => {
    prune(view)
    rank(loader._loadingQueue, view)
  }
}

/**
 * Orders every streaming loader a `LidarControl` holds. The control keeps them in private maps
 * and starts a loader's first selection in the tick it reports the cloud loaded, so call this
 * from its `statechange`, which comes just before; a loader already ordered is left alone.
 */
export function orderControlStreaming(control: object) {
  const held = control as {
    _eptStreamingLoaders?: Map<string, OrderedLoader>
    _streamingLoaders?: Map<string, OrderedLoader>
  }
  held._eptStreamingLoaders?.forEach(orderCoarseFirst)
  held._streamingLoaders?.forEach(orderCoarseFirst)
}
