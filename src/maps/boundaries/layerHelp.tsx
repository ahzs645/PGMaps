import type { ReactNode } from 'react'
import type { BoundarySource } from '@/lib/studyArea'

/** What a reader has to know about a source before using its areas, behind the (i) on its card. */
export const LAYER_HELP: Partial<Record<BoundarySource, ReactNode>> = {
  postal: (
    <div className="space-y-2">
      <p>
        Two-character areas are groups made here by merging the FSAs that share a prefix, so one can have disconnected
        parts. The region and the prefixes are built from the 191 census FSA polygons of 2021, simplified at 25 m.
      </p>
      <p>There are no 4-, 5- or 6-character areas: FSA polygons cannot say where to draw those.</p>
      <a
        className="underline"
        href="https://www150.statcan.gc.ca/n1/pub/92-179-g/92-179-g2021001-eng.htm"
        target="_blank"
        rel="noreferrer"
      >
        Source and methodology
      </a>
    </div>
  ),
  namedWatershed: (
    <p>
      Each area is everything that drains to a named river, so a large river’s area holds the areas of the rivers that
      feed it, and the boundaries overlap by design. A higher stream order is a larger river.
    </p>
  ),
  watershed: (
    <p>
      Assessment watersheds lie inside watershed groups. Major river basins come from another atlas and record no link
      to either, so they stand beside the ladder.
    </p>
  ),
}
