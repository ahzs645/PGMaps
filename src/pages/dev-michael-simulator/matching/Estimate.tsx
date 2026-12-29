import { CandidateCard, NotSettled } from '@/components/photo-matching/CandidateCard'
import type { PhotoPose } from '@/lib/photoMatching/photoPose'
import type { TerrainResponse } from './terrain'
import { across, sameCamera } from './camera'
import { Picture } from './FrameView'

type Match = Extract<TerrainResponse, { kind: 'search' | 'landmarks' }> & { pose: PhotoPose }

export function Estimate({
  result,
  pose,
  edit,
}: {
  result: Match
  pose: PhotoPose
  edit: (camera: PhotoPose) => void
}) {
  if (result.kind === 'landmarks') {
    const { fit, candidate } = result
    if (!fit.ok) return <NotSettled>{fit.reason}</NotSettled>
    const moves = fit.mode === 'position'
    return (
      <ul className="list-none">
        <CandidateCard
          label="Landmark estimate"
          camera={{ ...fit.pose, hfov: across(fit.pose) }}
          size={pose}
          inUse={sameCamera(fit.pose, pose)}
          picture={candidate ? <Picture pixels={candidate} /> : null}
          facts={fit.facts}
          cautions={fit.cautions}
          details={[
            'Only the points you matched in this frame are used.',
            moves
              ? 'Horizontal position may move around your chosen camera with a 25 m prior. Absolute height and lens stay fixed.'
              : 'Camera position and lens stay fixed.',
          ]}
          useLabel={moves ? 'Try this camera' : 'Try these angles'}
          onUse={() => edit(fit.pose)}
        />
      </ul>
    )
  }
  const { best, reason, candidate } = result
  if (!best) return <NotSettled>{reason || 'Try a frame with a clear, distant ridge.'}</NotSettled>
  if (best.ambiguous) {
    const caption = best.runnerUp
      ? 'Headings of ' +
        Math.round(best.bearing) +
        '° and ' +
        Math.round(best.runnerUp.bearing) +
        '° fit about equally well.'
      : 'Several headings fit about equally well.'
    return <NotSettled>{caption} Check the position or choose a clearer frame.</NotSettled>
  }
  if (!best.trustworthy) return <NotSettled>Too little of the ridge agrees. Check the location and lens.</NotSettled>
  const guess = { ...result.pose, bearing: best.bearing, pitch: best.pitch, roll: best.roll }
  return (
    <ul className="list-none">
      <CandidateCard
        label="Skyline estimate"
        camera={{ ...guess, hfov: across(guess) }}
        size={pose}
        inUse={sameCamera(guess, pose)}
        picture={candidate ? <Picture pixels={candidate} /> : null}
        facts={[
          best.fit.agreeing + ' of ' + best.fit.columns + ' columns agree',
          Math.round(best.fit.span * 100) + '% span',
        ]}
        details={[
          'Searched all headings at this camera position and lens, with tilt within 35° and roll within 15°.',
          'Compared distant ridges. Nearby brush, trees, buildings and people can hide the skyline.',
        ]}
        cautions={['The camera position is an estimate. Check the outlines against independent landmarks.']}
        useLabel="Try these angles"
        onUse={() => edit(guess)}
      />
    </ul>
  )
}
