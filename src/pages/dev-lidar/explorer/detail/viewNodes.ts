import { plotBox, type ClipBox } from '../tools/clip'
import type { Cloud } from '../cloud'
import type { DetailNode } from '../local/detail/source'
import type { Bounds } from '../sceneData'

/** A node is worth reading once its box is this many CSS pixels long. Smaller, and the returns above it are enough. */
const LEAST_PIXELS = 130

/**
 * The nodes to draw for a view, the largest on the screen first, until `limit` returns are reached. Parents always come
 * with their children, because each level only adds to the one above it.
 */
export function chooseNodes(
  nodes: readonly DetailNode[],
  children: ReadonlyMap<number, readonly number[]>,
  /** Pixels per metre at the nearest part of a box, or null out of view. */
  scaleOf: (box: Bounds) => number | null,
  limit: number,
  hidden?: (box: Bounds) => boolean,
) {
  const queue: { node: number; pixels: number }[] = []
  const consider = (parent: number) => {
    for (const node of children.get(parent) ?? []) {
      const { box } = nodes[node]
      if (hidden?.(box)) continue
      const scale = scaleOf(box)
      if (scale === null) continue
      const pixels = scale * Math.max(box[3] - box[0], box[4] - box[1], box[5] - box[2])
      if (pixels < LEAST_PIXELS) continue
      // Few enough boxes are in view that a sorted list does.
      let at = queue.length
      while (at > 0 && queue[at - 1].pixels >= pixels) at--
      queue.splice(at, 0, { node, pixels })
    }
  }
  const chosen: number[] = []
  let total = 0
  consider(-1)
  for (let next = queue.pop(); next; next = queue.pop()) {
    const { count } = nodes[next.node]
    // A smaller one further away may still fit, but its neighbours would then be missing at the same size.
    if (total + count > limit) break
    total += count
    if (count) chosen.push(next.node)
    consider(next.node)
  }
  return chosen
}

export function childrenOf(nodes: readonly DetailNode[]) {
  const children = new Map<number, number[]>()
  nodes.forEach(({ parent }, i) => {
    const list = children.get(parent)
    if (list) list.push(i)
    else children.set(parent, [i])
  })
  return children
}

/** Whether a clip box leaves nothing of a node. */
export function clippedAway(cloud: Cloud, clip: ClipBox | null) {
  if (!clip) return undefined
  const most = plotBox(cloud)
  const low = clip.low.map((v, i) => (v <= most.low[i] ? -Infinity : v)),
    high = clip.high.map((v, i) => (v >= most.high[i] ? Infinity : v))
  return (box: Bounds) =>
    clip.keep === 'inside'
      ? low.some((v, i) => box[i + 3] < v || box[i] > high[i])
      : low.every((v, i) => box[i] >= v && box[i + 3] <= high[i])
}
