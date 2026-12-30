import { AsyncResult } from 'effect/reactivity'
import { CameraFiles } from '@/components/photo-matching/CameraFiles'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { StyledSelect } from '@/components/ui/form-field'
import { cameraFile } from '@/lib/photoMatching/matchedCamera'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { replayAt } from '../core/route'
import { references } from '../core/observations'
import { loadedCamerasAtom } from '../state/frames'
import { cameraCaseAt, exactTime, frameTime, type FrameCamera } from './camera'

const fileName = 'trip-cameras.json'

export function CameraLibrary({
  kept,
  go,
  current,
  sampled,
  available,
}: {
  kept: FrameCamera[]
  current: FrameCamera
  go: (time: number, imported?: FrameCamera) => void
  sampled: boolean
  available?: readonly number[]
}) {
  const [opened, load] = useOwnedRun(loadedCamerasAtom)
  const error = failureText(opened, 'Could not read camera estimates.')
  const found = settledSuccess(opened)
  // A neighbouring frame may be on the other side of a cut. Never assign
  // an imported pose to a time that is missing from the active archive.
  const exact = found?.filter((c) => frameTime(c.time, sampled, available) === c.time) ?? []
  const missing = (found?.length ?? 0) - exact.length
  const cameras = kept.map(cameraCaseAt)
  const choices = (items: FrameCamera[], loaded = false) => {
    const label = loaded ? 'Review a camera from file' : 'Open a camera kept in this tab'
    return (
      <StyledSelect
        value=""
        aria-label={label}
        placeholder={label}
        searchPlaceholder="Find a time or place"
        onValueChange={(value) => {
          const picked = items[Number(value)]
          if (picked) go(picked.time, loaded ? picked : undefined)
        }}
      >
        {items.map((item, i) => (
          <option key={item.time} value={i}>
            {exactTime(item.time)} ·{' '}
            {references.find((ref) => ref.time === item.time)?.title ?? replayAt(item.time).stop.name}
          </option>
        ))}
      </StyledSelect>
    )
  }
  return (
    <div className="space-y-2 border-t pt-3">
      <h3 className="text-sm font-semibold">Camera estimates · {kept.length} in this tab</h3>
      {!!kept.length && choices(kept)}
      <div className="flex flex-wrap gap-2">
        <CameraFiles
          cameras={cameras}
          fileName={fileName}
          disabled={AsyncResult.isWaiting(opened)}
          onOpen={(files) => load({ file: files[0], size: current.pose })}
        />
        {!!cameras.length && (
          <SaveAsButton
            size="xs"
            suggestedName={fileName}
            fileType={{ mime: 'application/json', extension: 'json', description: 'Camera estimates' }}
            content={() => cameraFile(cameras)}
          />
        )}
      </div>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {found && (
        <>
          <p role="status">
            {found.length} in file.{' '}
            {!!exact.length && 'Choose a camera, check the frame and keep the estimate to add it here.'}
          </p>
          {!!exact.length && choices(exact, true)}
          {missing > 0 && (
            <p className="text-warning">
              {missing} {missing === 1 ? 'camera needs a missing frame' : 'cameras need missing frames'}. Link the
              original film or open a ZIP with those exact times.
            </p>
          )}
        </>
      )}
      <p className="text-muted-foreground">
        Save the times and camera estimates before leaving or changing videos. Pictures stay out of the file.
      </p>
    </div>
  )
}
