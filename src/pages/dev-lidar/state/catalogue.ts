/**
 * The LiDAR catalogue tool's reads (`/dev/lidar/catalogue/`): the STAC search of LidarBC's elevation
 * and point-cloud files over the area the person chose, and the UAV imagery collection, read once.
 * Each is a read family keyed by its request and a retry count (`state/reads.ts`): a new area or a
 * retry is a new read, and the one nobody reads any more is interrupted and its fetches aborted.
 * The searches themselves are plain functions (`src/lib/lidar/stacCatalogue.ts`,
 * `src/lib/uavImagery/uavCatalogue.ts`). Portable.
 */
import { searchLidarCatalogue, type CatalogueArea, type CatalogueSearch } from '@/lib/lidar/stacCatalogue'
import { readUavCatalogue, type UavImage } from '@/lib/uavImagery/uavCatalogue'
import { readFamily } from '@/lib/state/reads'
import { timedRead } from './reads'

export interface CatalogueRequest {
  area: CatalogueArea
  attempt: number
}

const failed = (error: unknown) => (error instanceof Error ? error.message : 'The catalogue could not be read.')

/** Both LiDAR collections over the area: 60 s (a few pages of a few hundred items each). */
export const catalogueSearchAtom = readFamily('lidar:stac-catalogue', (request: CatalogueRequest) =>
  timedRead<CatalogueSearch>((fetch, signal) => searchLidarCatalogue(request.area, { fetch, signal }), {
    timeoutMs: 60_000,
    timedOut: 'The catalogue at images.a11s.one took longer than a minute to answer.',
    failed,
  }),
)

/** The UAV collection, whole (a few hundred items): 30 s. */
export const uavCatalogueAtom = readFamily(
  'lidar:uav-catalogue',
  // The retry count only keys the read: a retry is a new atom.
  (_attempt: number) =>
    timedRead<{ images: UavImage[]; truncated: boolean }>((fetch, signal) => readUavCatalogue({ fetch, signal }), {
      timeoutMs: 30_000,
      timedOut: 'The UAV imagery catalogue took longer than 30 s to answer.',
      failed,
    }),
)
