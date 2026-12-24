/** The views a building search found, on the shared candidate card. */
import { useCallback, useMemo } from 'react'

import { CandidateCard, NotSettled } from '@/components/photo-matching/CandidateCard'
import type { BuildingView } from '@/lib/photoMatching/buildingFit'
import { resizedCamera, surfaceDepth } from '@/lib/photoMatching/surfaceProjection'
import type { Model } from './campusPhotoScene'
import { spot, viewPose, type Change, type Photo, type Shot } from './campusShot'
import type { Camera } from './campusPhoto'

/** Wide enough to tell one wing from another. */
const PICTURE_WIDTH = 132

/** The building from one view, nearer walls darker: enough to tell the views apart without an engine for each. */
function ViewPicture({ model, pose, label }: { model: Model; pose: Camera; label: string }) {
  const width = PICTURE_WIDTH
  const height = Math.max(1, Math.round((width * pose.height) / pose.width))
  const draw = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      const context = canvas?.getContext('2d')
      if (!context) return
      const depth = surfaceDepth(
        { positions: model.drawing.positions, indices: model.drawing.indices },
        { eye: model.point(spot(pose)), pose: resizedCamera(pose, { width, height }) },
      )
      const picture = context.createImageData(width, height)
      const seen = depth.filter((d) => d > 0).sort()
      const near = seen[Math.floor(seen.length * 0.02)] ?? 1
      const far = Math.max(near * 1.2, seen[Math.floor(seen.length * 0.98)] ?? near)
      depth.forEach((d, i) => {
        const at = i * 4
        const shade = d > 0 ? 70 + 130 * Math.min(1, Math.max(0, Math.log(d / near) / Math.log(far / near))) : 0
        // An edge where the depth jumps draws the rooflines.
        const edge = d > 0 && Math.abs(d - (depth[i - 1] || d * 2)) > d * 0.08
        const [r, g, b] = d > 0 ? (edge ? [35, 45, 60] : [shade, shade + 6, shade + 14]) : [214, 229, 240]
        picture.data.set([r, g, b, 255], at)
      })
      context.putImageData(picture, 0, 0)
    },
    [model, pose, width, height],
  )
  return <canvas ref={draw} width={width} height={height} className="h-full w-full" role="img" aria-label={label} />
}

export function CampusPhotoCandidates({
  shot,
  photo,
  model,
  change,
}: {
  shot: Shot
  photo: Photo
  model: Model
  change: Change
}) {
  const { candidates = [], selection, source } = shot
  if (!candidates.length) return null
  return (
    <div className="space-y-2">
      {shot.unsettled && (
        <NotSettled>
          {shot.source === 'outline'
            ? 'Another view fits about as well. Check the walls and windows.'
            : 'Several views fit about as well. Compare them, then choose one.'}
        </NotSettled>
      )}
      <ol className="space-y-2" aria-label="Possible views">
        {candidates.map((view, i) => (
          <Candidate
            key={i}
            n={i + 1}
            view={view}
            photo={photo}
            model={model}
            inUse={i === selection && source === 'outline'}
            onUse={(pose) => change({ selection: i, pose, source: 'outline', request: undefined })}
          />
        ))}
      </ol>
    </div>
  )
}

function Candidate({
  n,
  view,
  photo,
  model,
  inUse,
  onUse,
}: {
  n: number
  view: BuildingView
  photo: Photo
  model: Model
  inUse: boolean
  onUse: (pose: Camera) => void
}) {
  const pose = useMemo(() => viewPose(model, photo, view), [model, photo, view])
  const share = view.matched / view.columns
  return (
    <CandidateCard
      label={`View ${n}`}
      inUse={inUse}
      size={photo}
      picture={<ViewPicture model={model} pose={pose} label={`The model from view ${n}`} />}
      camera={view}
      facts={[
        `${view.matched} of ${view.columns} roofline samples agree`,
        `median off ${Math.round((view.error * photo.width) / photo.pixels.width)} px`,
      ]}
      cautions={share < 0.55 ? ['Weak match. Fewer than 55% of the roofline samples agree.'] : []}
      onUse={() => onUse(pose)}
    />
  )
}
