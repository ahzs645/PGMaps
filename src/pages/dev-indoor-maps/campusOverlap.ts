import { sameFraming, transferCamera } from '@/lib/photoMatching/photoOverlap'
import { openPhotoFeatureMatcher } from '@/lib/photoMatching/photoFeatureClient'
import { surfaceCamera, resizedCamera, type Vec3 } from '@/lib/photoMatching/surfaceProjection'
import { photoFrame, type Camera, type Origin } from './campusPhoto'

type Frame = { i: number; pixels: ImageData; pose: Camera }
export type OverlapRequest = { reference: Frame; targets: Frame[]; origin: Origin; eye: Vec3; depth: Float32Array }

// One checked source, one descriptor cache. A suggested camera never
// becomes a reference by itself. That would propagate registration drift.
export async function matchNeighbours({ reference, targets, origin, eye, depth }: OverlapRequest, signal: AbortSignal) {
  const frame = photoFrame(origin)
  const ref = resizedCamera(reference.pose, reference.pixels)
  const camera = surfaceCamera({ eye, pose: ref })
  const lookup = (_: Camera, [x, y]: [number, number]) => {
    const point = camera.sample(depth, x, y)
    return point ? frame.at(...point) : null
  }
  const matcher = openPhotoFeatureMatcher(signal)
  try {
    const results = []
    for (const { i, pixels, pose } of targets) {
      signal.throwIfAborted()
      const target = resizedCamera(pose, pixels)
      const { matches, reciprocal } = await matcher.match({
        reference: { key: String(reference.i), pixels: results.length ? undefined : reference.pixels },
        target: { key: String(i), pixels },
        focalRatio: target.focalPx / target.width / (ref.focalPx / ref.width),
      })
      const duplicate = sameFraming(ref, target, matches)
      const fit = transferCamera(ref, duplicate ? resizedCamera(ref, pixels) : target, lookup, matches, 'nearby')
      const result = fit.status === 'insufficient' ? null : fit
      const summary = result?.model === 'adjusted' ? result.adjusted : result?.fixed
      const px = (error: number) => (error * pixels.width) / 1050
      results.push({
        i,
        matches: matches.length,
        reciprocal,
        duplicate,
        controls: fit.controls,
        agrees: fit.status !== 'insufficient' && fit.status !== 'inconsistent',
        pose: result?.pose ? resizedCamera(result.pose, pose) : null,
        median: summary ? px(summary.medianPx) : null,
        p90: summary ? px(summary.p90Px) : null,
        reason:
          matches.length === 0
            ? 'No verified overlap'
            : fit.status === 'insufficient'
              ? fit.reason
              : fit.status === 'inconsistent'
                ? 'Held-out regions disagree'
                : 'Review estimate',
      })
    }
    return results
  } finally {
    matcher.close()
  }
}
