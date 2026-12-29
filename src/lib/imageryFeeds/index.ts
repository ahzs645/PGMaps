/**
 * The imagery feeds a page can offer on a timeline, in chooser order. A new feed is one module
 * meeting `ImageryFeed` (`feed.ts`) and one entry here; `docs/imagery-feeds.md` is the recipe.
 */
import type { ImageryFeed } from './feed'
import { GIBS_HLS_FEED } from './gibsHlsFeed'
import { SENTINEL2_FEED } from './sentinel2Feed'
import { WAYBACK_FEED } from './waybackFeed'

export const IMAGERY_FEEDS: readonly ImageryFeed<unknown>[] = [
  WAYBACK_FEED as ImageryFeed<unknown>,
  SENTINEL2_FEED as ImageryFeed<unknown>,
  GIBS_HLS_FEED as ImageryFeed<unknown>,
]

/** Sources supported on maps with HTTPS tiles and no custom tile protocol. */
/** The source dated imagery opens on: the outdoors planner's, on the site and in PGMaps Field. */
export const DEFAULT_DATED_FEED = GIBS_HLS_FEED as ImageryFeed<unknown>

export const TILED_IMAGERY_FEEDS = IMAGERY_FEEDS.filter((feed) => !feed.tileProtocol)

export function imageryFeedById(id: string | null | undefined): ImageryFeed<unknown> | undefined {
  return IMAGERY_FEEDS.find((feed) => feed.id === id)
}

export { GIBS_HLS_FEED, SENTINEL2_FEED, WAYBACK_FEED }
