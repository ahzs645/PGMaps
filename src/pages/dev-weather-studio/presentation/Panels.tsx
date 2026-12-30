import { BookmarkPlus, Camera, Download, Focus, Mic, Monitor, Play, Square, Trash2, Upload, Video } from 'lucide-react'
import { useId, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { downloadBlob } from '@/lib/download'
import { describe } from './cameras'
import { frameRates, frames, type FramePreset } from './capture'
import type { useCapture } from './useCapture'
import type { useTour } from './useTour'

export const section = 'space-y-2 bg-transparent px-0 py-3 text-xs'
const action = 'h-8 px-2 text-xs touch:min-h-10'
type Capture = ReturnType<typeof useCapture>
type CameraControls = { camera: ReturnType<typeof useTour>; ready: boolean; done: () => void }

function captureStatus({ format, recordingSince, saving, fps, microphone, requesting, canNarrate }: Capture) {
  if (saving) return 'Preparing your download…'
  if (!format) return 'Video recording is unavailable in this browser.'
  if (requesting) return 'Waiting for microphone permission. Cancel here to skip recording.'
  if (recordingSince === 'starting') {
    return (microphone ? 'Microphone on. ' : '') + 'Starting the video encoder. Keep this tab visible.'
  }
  if (recordingSince !== null)
    return (
      (microphone ? 'Microphone on. ' : 'Recording silently. ') + 'Switching between map and storm ends the recording.'
    )
  if (microphone)
    return 'Record with mic requests access to your microphone. Audio stays on this device. Each new recording defaults to silent.'
  return (
    'Exports include the time and sources. Silent ' +
    format +
    ' video runs at up to ' +
    fps +
    ' fps.' +
    (canNarrate ? '' : ' Microphone input is unavailable here.')
  )
}

export function CapturePanel({
  capture,
  ready,
  preset,
  setPreset,
  legendNote,
}: {
  capture: Capture
  ready: boolean
  preset: FramePreset
  setPreset: (preset: FramePreset) => void
  legendNote?: string
}) {
  const recording = capture.recordingSince !== null
  const starting = capture.recordingSince === 'starting'
  const status = useId()
  return (
    <SidebarSection className={section} title="Capture" headingLevel={3}>
      <SelectField
        label="Output size"
        hideLabel
        value={preset}
        description={
          preset === 'screen'
            ? undefined
            : 'Fits the current view, including margins. Present to frame the scene. Larger output resamples the same data.'
        }
        disabled={recording}
        onChange={(event) => setPreset(event.target.value as FramePreset)}
      >
        {Object.entries(frames).map(([key, frame]) => (
          <option key={key} value={key}>
            {frame.label}
          </option>
        ))}
      </SelectField>
      {capture.format && (
        <>
          <SegmentedControl
            label="Target frame rate"
            size="sm"
            options={frameRates.map((value) => ({ value, label: value + ' fps', disabled: recording }))}
            value={capture.fps}
            onChange={capture.setFps}
          />
          {capture.canNarrate && (
            <SegmentedControl
              label="Video sound"
              size="sm"
              options={[
                { value: 'silent', label: 'Silent', disabled: recording },
                { value: 'microphone', label: 'Microphone', icon: Mic, disabled: recording },
              ]}
              value={capture.sound}
              onChange={capture.setSound}
            />
          )}
        </>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="outline"
          size="sm"
          className={action}
          disabled={!ready || recording || capture.saving}
          onClick={capture.savePng}
        >
          <Camera /> Save PNG
        </Button>
        <Button
          variant={recording ? 'destructive' : 'outline'}
          size="sm"
          className={recording ? action + ' bg-red-700 text-white hover:bg-red-800' : action}
          aria-describedby={status}
          disabled={(!recording && (!ready || !capture.format)) || capture.saving}
          onClick={recording ? capture.stopRecording : capture.startRecording}
        >
          {recording ? (
            <>
              <Square /> {starting ? 'Cancel start' : 'Stop & save'}
            </>
          ) : capture.microphone ? (
            <>
              <Mic /> Record with mic
            </>
          ) : (
            <>
              <Video /> Record
            </>
          )}
        </Button>
      </div>
      <Button
        variant="outline"
        size="sm"
        className={action + ' w-full'}
        aria-pressed={capture.outputOpen}
        title="Local window for a second display or OBS. No sound or streaming."
        disabled={!capture.outputOpen && !ready}
        onClick={capture.toggleOutput}
      >
        <Monitor /> {capture.outputOpen ? 'Close clean output' : 'Open clean output'}
      </Button>
      {capture.outputOpen && (
        <p className="text-[11px] leading-4 text-muted-foreground">
          Move the window to another display or capture it in OBS. Silent, up to 1080p at 15 fps. Keep this tab visible.
        </p>
      )}
      {capture.error && (
        <InlineAlert tone="error" className="text-red-200">
          {capture.error}
        </InlineAlert>
      )}
      {legendNote && <InlineAlert>{legendNote}</InlineAlert>}
      <p id={status} className="text-[11px] leading-4 text-muted-foreground" role="status">
        {captureStatus(capture)}
      </p>
      {capture.last && !recording && !capture.saving && (
        <TextButton onClick={() => capture.last && downloadBlob(capture.last.blob, capture.last.name)}>
          <Download className="size-3.5" /> Download last{' '}
          {capture.last.blob.type.startsWith('video')
            ? 'video'
            : capture.last.blob.type === 'application/zip'
              ? 'ZIP'
              : 'image'}{' '}
          again
        </TextButton>
      )}
    </SidebarSection>
  )
}

export function CameraPanel({ camera, ready, done }: CameraControls) {
  const file = useRef<HTMLInputElement>(null)
  return (
    <SidebarSection
      className={section}
      title="Camera tour"
      headingLevel={3}
      actions={
        <TextButton onClick={camera.add} disabled={!ready || camera.touring}>
          <BookmarkPlus className="size-3.5" /> Save view
        </TextButton>
      }
    >
      {camera.error && (
        <InlineAlert tone="error" className="text-red-200">
          {camera.error}
        </InlineAlert>
      )}
      {camera.stops.length > 0 && (
        <>
          <div className="flex items-center gap-1">
            <SelectField
              label="Saved view"
              hideLabel
              fieldClassName="min-w-0 flex-1"
              disabled={camera.touring}
              value={camera.selected}
              onChange={(event) => camera.setChoice(Number(event.target.value))}
            >
              {camera.stops.map((view, i) => (
                <option key={i} value={i}>
                  {i + 1} · {view.caption?.trim() || describe(view)}
                </option>
              ))}
            </SelectField>
            <Button
              variant="outline"
              className={action}
              size="sm"
              aria-label="Go to saved view"
              disabled={camera.touring}
              title="Go to saved view"
              onClick={() => {
                done()
                camera.play([camera.stops[camera.selected]])
              }}
            >
              <Focus />
            </Button>
            <Button
              variant="ghost"
              className={action}
              size="sm"
              aria-label="Delete saved view"
              disabled={camera.touring}
              title="Delete saved view"
              onClick={camera.remove}
            >
              <Trash2 />
            </Button>
          </div>
          <FormField label="Tour caption" description="Replaces the headline while touring this view.">
            <input
              className={FORM_INPUT_CLASS}
              maxLength={80}
              disabled={camera.touring}
              placeholder={describe(camera.stops[camera.selected])}
              value={camera.stops[camera.selected].caption ?? ''}
              onChange={(event) => camera.rename(event.target.value)}
            />
          </FormField>
        </>
      )}
      {camera.stops.length >= 2 ? (
        <>
          <NumericRangeField
            label="Time per view"
            unit="s"
            min={2}
            max={12}
            value={camera.seconds}
            disabled={camera.touring}
            onChange={camera.setSeconds}
          />
          <Button
            variant="outline"
            size="sm"
            className="w-full"
            onClick={() => {
              done()
              if (camera.touring) camera.stopTour()
              else camera.play(camera.stops)
            }}
          >
            {camera.touring ? (
              <>
                <Square /> Stop tour
              </>
            ) : (
              <>
                <Play /> Play tour · {camera.stops.length} views
              </>
            )}
          </Button>
        </>
      ) : (
        <p className="text-[11px] leading-4 text-muted-foreground">
          Save two views to play them in order. Each scene has its own tour.
        </p>
      )}
      <div className="flex items-center justify-between gap-2">
        <input
          ref={file}
          hidden
          aria-label="Load tour JSON"
          type="file"
          accept=".json,application/json"
          onChange={(event) => {
            const selection = event.target.files?.[0]
            event.target.value = ''
            if (selection) void camera.loadFile(selection)
          }}
        />
        <TextButton disabled={camera.touring} onClick={() => file.current?.click()}>
          <Upload className="size-3.5" /> {camera.stops.length ? 'Append tour' : 'Load tour'}
        </TextButton>
        {!!camera.stops.length && (
          <TextButton onClick={camera.saveFile}>
            <Download className="size-3.5" /> Save tour JSON
          </TextButton>
        )}
      </div>
    </SidebarSection>
  )
}

export function PresentationActions({ capture, camera, ready, done }: CameraControls & { capture: Capture }) {
  return (
    <>
      {capture.recordingSince === null && (
        <>
          <Button
            variant="secondary"
            size="sm"
            disabled={capture.saving || !ready}
            onClick={capture.savePng}
            aria-label="Save PNG"
            title="Save PNG"
          >
            <Camera />
          </Button>
          {capture.format && (
            <Button
              variant="secondary"
              size="sm"
              disabled={capture.saving || !ready}
              onClick={capture.startRecording}
              aria-label={capture.microphone ? 'Record with mic' : 'Record'}
              title={capture.microphone ? 'Record with mic' : 'Record'}
            >
              {capture.microphone ? <Mic /> : <Video />}
            </Button>
          )}
        </>
      )}
      {!camera.touring && camera.stops.length >= 2 && (
        <Button
          variant="secondary"
          size="sm"
          title="Play tour"
          aria-label="Play tour"
          onClick={() => {
            done()
            camera.play(camera.stops)
          }}
        >
          <Play />
        </Button>
      )}
    </>
  )
}
