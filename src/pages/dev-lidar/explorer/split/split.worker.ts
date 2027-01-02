import type { Search } from './found'
import type { Returns } from './gather'
import { findGround } from './ground'
import { splitTrees, type Split } from './trees'

export interface SplitRequest extends Returns {
  /** Z is an elevation, so the ground under it has to be found first. */
  elevations: boolean
  search: Search
}
export type SplitReply = { split: Split } | { error: string }

self.onmessage = ({ data }: MessageEvent<SplitRequest>) => {
  try {
    const { positions, classes, elevations, search } = data
    const ground = elevations && positions.length ? findGround(positions, classes) : null
    const split = splitTrees(positions, ground, search, search.spot ?? undefined)
    self.postMessage({ split } satisfies SplitReply, {
      transfer: [split.boxes.buffer, ...(ground ? [ground.cells.buffer] : [])],
    })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'The trees could not be split.' } satisfies SplitReply)
  }
}
