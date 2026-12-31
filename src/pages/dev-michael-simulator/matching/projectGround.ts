import type { PhotoPose } from '@/lib/photoMatching/photoPose'
import { castRay } from '@/lib/photoMatching/photoViews'
import type { Elevations } from '../state/trip'
import type { XY } from '../core/observations'
import { inGrid } from './links'

/** Visual Quality's line of sight. Avoid projecting through missing grid cells
 * or from below the terrain. The returned point is an estimate only. */
export function projectGround(pose: PhotoPose, [x, y]: XY, grid: Pick<Elevations, 'at'>) {
  if (!inGrid([pose.lng, pose.lat]) || !(pose.altitudeMeters > grid.at(pose.lng, pose.lat))) return null
  return castRay(
    pose,
    { elevationAt: (lng, lat) => (inGrid([lng, lat]) ? grid.at(lng, lat) : NaN) },
    (x * pose.width) / 100,
    (y * pose.height) / 100,
    75000,
  )
}
