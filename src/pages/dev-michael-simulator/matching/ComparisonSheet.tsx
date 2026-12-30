import { SaveCheckSheet } from '@/components/photo-matching/SaveCheckSheet'
import { worstCheckPoint, type PairResidualRow } from '@/lib/photoMatching/pairResiduals'
import type { PointPairs } from '@/lib/photoMatching/pointPairs'
import type { Pixels } from '@/lib/photoMatching/skylineFit'
import { across, exactTime, frameLabel, sameCamera, type FrameCamera } from './camera'
import { asImageData } from './Picture'
import type { TerrainResponse } from './terrain'

/** Created only when the reviewer chooses to save the comparison. */
function canvas(pixels: Pixels) {
  const picture = document.createElement('canvas')
  picture.width = pixels.width
  picture.height = pixels.height
  const context = picture.getContext('2d')
  if (!context) throw Error('Could not draw the comparison.')
  context.putImageData(asImageData(pixels), 0, 0)
  return picture
}

type Candidate = Extract<TerrainResponse, { kind: 'search' | 'landmarks' }> & { pose: FrameCamera['pose'] }
export function ComparisonSheet({
  active,
  resolution,
  points,
  rows,
  result,
  pixels,
  model,
}: {
  active: FrameCamera
  resolution: string
  points: PointPairs
  rows: PairResidualRow[]
  result?: Candidate
  pixels: Pixels
  model: Pixels
}) {
  const { pose, time } = active
  const fit = result?.kind === 'landmarks' && result.fit.ok && sameCamera(result.fit.pose, pose) ? result.fit : null
  const ridge =
    result?.kind === 'search' &&
    result.best?.trustworthy &&
    !result.best.ambiguous &&
    sameCamera({ ...result.pose, bearing: result.best.bearing, pitch: result.best.pitch, roll: result.best.roll }, pose)
      ? result.best
      : null
  const source = fit
    ? fit.mode === 'point'
      ? 'One landmark with roll and lens held'
      : 'User-matched landmarks'
    : ridge
      ? 'Matched skyline at an estimated position'
      : 'Camera under review'
  return (
    <SaveCheckSheet
      name={frameLabel(time)}
      facts={{
        camera: { ...pose, hfov: across(pose) },
        acceptedAt: null,
        how: source + ' · film time ' + exactTime(time),
        solve: fit?.solve,
        pairedCount: rows.length,
        checks: worstCheckPoint(rows),
        outline: ridge ? ridge.fit.agreeing + ' of ' + ridge.fit.columns + ' skyline columns agree.' : null,
        doubts: ['The camera position is estimated. The terrain omits buildings, vegetation and small objects.'],
      }}
      pairs={points.pairs}
      rows={rows}
      credits={'USGS 3DEP · ' + resolution + ' grid at camera. Distant terrain uses coarser cells.'}
      pictures={async () => ({ photo: canvas(pixels), scene: canvas(model) })}
    />
  )
}
