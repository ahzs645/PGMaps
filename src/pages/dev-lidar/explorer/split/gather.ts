import type { Cloud } from '../cloud'
import type { DetailSource } from '../local/detail/source'
import type { Search } from './found'

/** Returns to split at once, those read from the file included. */
const MOST_RETURNS = 3_000_000
/** Metres round the circle that are read too: crowns reach over its edge, and so does the ground under them. */
const MARGIN = 8

export interface Returns {
  positions: Float32Array<ArrayBuffer>
  classes?: Uint8Array<ArrayBuffer>
}

/**
 * The returns of a place. An opened file can have more there than are displayed. Its nodes come coarsest first, so when
 * there are too many the ones left out are spread evenly.
 */
export async function gather(
  cloud: Cloud,
  source: DetailSource | null,
  spot: Search['spot'],
  signal: AbortSignal,
  onRead?: (done: number, of: number) => void,
): Promise<Returns> {
  const reach = spot ? spot.radius + MARGIN : Infinity
  const pieces: { positions: Float32Array; classes?: Uint8Array; rows: Uint32Array; n: number }[] = []
  let total = 0
  const take = ({ positions, classification }: Cloud) => {
    const rows = new Uint32Array(positions.length / 3)
    let n = 0
    for (let i = 0; i < rows.length; i++) {
      const own = classification?.[i]
      // Marked as noise by the survey: birds, or an error far under the ground.
      if (own === 7 || own === 18) continue
      if (!spot || Math.hypot(positions[3 * i] - spot.x, positions[3 * i + 1] - spot.y) <= reach) rows[n++] = i
    }
    pieces.push({ positions, classes: classification, rows, n })
    total += n
  }
  take(cloud)
  const nodes = (source?.nodes ?? []).flatMap(({ count, box: [x0, y0, , x1, y1], depth }, node) => {
    const away = spot ? Math.hypot(Math.max(x0 - spot.x, 0, spot.x - x1), Math.max(y0 - spot.y, 0, spot.y - y1)) : 0
    return count && away <= reach ? [{ node, depth }] : []
  })
  nodes.sort((a, b) => a.depth - b.depth)
  // Two at a time, as the file's reader takes them.
  for (let i = 0; i < nodes.length && total < MOST_RETURNS; i += 2) {
    onRead?.(i, nodes.length)
    const read = await Promise.all(nodes.slice(i, i + 2).map(({ node }) => source!.load(node, signal)))
    signal.throwIfAborted()
    read.forEach(take)
  }
  const positions = new Float32Array(3 * total)
  const classes = pieces.every((piece) => piece.classes) ? new Uint8Array(total) : undefined
  let to = 0
  for (const piece of pieces)
    for (let k = 0; k < piece.n; k++, to++) {
      const i = piece.rows[k]
      positions.set(piece.positions.subarray(3 * i, 3 * i + 3), 3 * to)
      if (classes) classes[to] = piece.classes![i]
    }
  return { positions, classes }
}
