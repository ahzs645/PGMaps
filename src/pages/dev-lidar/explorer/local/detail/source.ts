/**
 * The returns of an opened file that its overview left out, in pieces that load as the camera comes near.
 *
 * The overview (`Cloud`) is what every count, grid, filter and export describes, and it never changes. A file with more
 * returns than that also has a `DetailSource`: an octree or quadtree of nodes that add to the overview without repeating
 * any of it. A worker holds the file; the page asks for one node at a time. Nothing leaves the browser.
 */
import type { Cloud } from '../../cloud'
import type { Bounds } from '../../sceneData'

export interface DetailNode {
  /** The box its own returns and those of its children lie in, in the overview's local metres. */
  box: Bounds
  /** Returns in this node alone. Zero for a node that only groups its children. */
  count: number
  /** 0 at the top. Parents come before their children. */
  depth: number
  /** Index of its parent in `nodes`, or -1. */
  parent: number
}

export interface DetailSource {
  nodes: readonly DetailNode[]
  /** All returns below the overview, before any are marked withheld. */
  count: number
  /**
   * The returns of one node, in the overview's own frame (origin, height reference, colour depth, models), so the same
   * colours and filters apply. Rejects with an AbortError when it is no longer wanted.
   */
  load(node: number, signal?: AbortSignal): Promise<Cloud>
  /** Stop the worker and let go of the file. */
  release(): void
}

// Identity binds a source to its overview. Neither exports nor saved views carry a file.
const sources = new WeakMap<Cloud, DetailSource>()
export const registerDetail = (cloud: Cloud, source: DetailSource) => void sources.set(cloud, source)
export const detailSource = (cloud: Cloud) => sources.get(cloud) ?? null
/** Stop the worker of a plot that closes. Safe for a plot without one, and to call twice. */
export function releaseDetail(cloud: Cloud) {
  sources.get(cloud)?.release()
  sources.delete(cloud)
}
