/** The Visual Quality adapter maps pixels to terrain. The shared fit also accepts visible mesh hits. */
import type { ElevationSource } from '@/lib/forestry/terrain/terrain'
import {
  transferCamera as transferOnSurface,
  type OverlapCamera,
  type ImageMatch,
  type TransferResult,
} from '../../lib/photoMatching/photoOverlap'
import { castRay } from './photoViews'

export type { ImageMatch, OverlapCamera, TransferResult } from '../../lib/photoMatching/photoOverlap'

const MAX_GROUND_METERS = 12000

export function transferCamera(
  reference: OverlapCamera,
  target: OverlapCamera,
  terrain: ElevationSource,
  matches: readonly ImageMatch[],
  allowPositionAdjustment = true,
): TransferResult {
  return transferOnSurface(
    reference,
    target,
    (camera, pixel) => castRay(camera, terrain, ...pixel, MAX_GROUND_METERS),
    matches,
    allowPositionAdjustment,
  )
}
