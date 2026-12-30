import { Archive, Film } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { StyledSelect, FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { dateLabel } from '../time'
import { section } from './Panels'
import {
  archiveScene,
  MAX_BYTES,
  MAX_FRAMES,
  replayIssue,
  replayPlan,
  webmAvailable,
  type ReplayOutput,
} from './replayPlan'
import type { Scene } from './types'
import type { useCapture } from './useCapture'

type Options = { scene: Scene; capture: ReturnType<typeof useCapture>; locked: boolean }
const rates = { '1': 1, '2': 2, '4': 4 } as const

export function ReplayPanel({ scene, capture, locked }: Options) {
  const { mode, map, stormCanvasRef, replay } = scene
  const [step, setStep] = useState(1)
  const [format, setFormat] = useState<ReplayOutput['format']>('zip')
  const [speed, setSpeed] = useState<keyof typeof rates>('2')
  const [viewport, setView] = useState({ width: 0, height: 0, container: null as HTMLElement | null })
  useEffect(() => {
    const el = mode === 'map' ? map?.getCanvas() : stormCanvasRef.current
    if (!el) return
    const update = () =>
      setView({ width: el.width, height: el.height, container: el.closest<HTMLElement>('.weather-studio') })
    const obs = new MutationObserver(update)
    obs.observe(el, { attributes: true, attributeFilter: ['width', 'height'] })
    update()
    return () => obs.disconnect()
  }, [mode, map, stormCanvasRef])
  if (
    !replay ||
    !['cyclone', 'jet', 'smoke-replay', 'hurricane', 'storm', 'clouds', 'fraser', 'milton-radar', 'interior'].includes(
      archiveScene(replay),
    )
  )
    return null
  const issue = locked ? 'Finish drawing or stop the camera tour to export replay frames.' : replayIssue(replay)
  const count = replay.layers.times.length
  const spacing = step < count ? step : 1
  const plan = replayPlan(count, spacing, viewport.width, viewport.height, format)
  const video = format === 'webm'
  const support = webmAvailable()
  const rate = rates[speed]
  const output: ReplayOutput = video ? { format, rate } : { format }
  const status = capture.progress
  const disabled = capture.saving || capture.recordingSince !== null
  return (
    <SidebarSection title="Replay frames" className={section} headingLevel={3}>
      {!issue && (
        <>
          <SegmentedControl
            label="Replay format"
            size="sm"
            value={format}
            onChange={setFormat}
            options={[
              { value: 'zip', label: 'PNG ZIP', disabled },
              { value: 'webm', label: 'WebM video', disabled: disabled || !support },
            ]}
          />
          {video && (
            <SegmentedControl
              label="Replay frame rate"
              size="sm"
              value={speed}
              onChange={setSpeed}
              options={[
                { value: '1', label: '1 fps', disabled },
                { value: '2', label: '2 fps', disabled },
                { value: '4', label: '4 fps', disabled },
              ]}
            />
          )}
          <div className="flex items-center gap-2">
            <StyledSelect
              aria-label="Replay frame interval"
              value={spacing}
              className={FORM_INPUT_CLASS}
              disabled={disabled}
              onChange={(e) => setStep(Number(e.target.value))}
            >
              {[1, 2, 3, 6]
                .filter((v) => v < count)
                .map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? 'All frames' : 'Every ' + n + ' steps'}
                  </option>
                ))}
            </StyledSelect>
            <Button
              className="shrink-0 px-2 text-xs"
              touchSize="default"
              variant="outline"
              size="field"
              disabled={disabled || !plan}
              onClick={() => plan && void capture.saveReplay(plan, output)}
            >
              {video ? <Film className="size-3.5" /> : <Archive className="size-3.5" />}
              {video ? 'Save WebM' : 'Save ZIP'}
            </Button>
          </div>
        </>
      )}
      <p className="leading-relaxed text-muted-foreground" role="status">
        {issue ||
          (plan ? (
            <>
              {plan.indexes.length}
              {video ? ' frames · ' + plan.indexes.length / rate + ' s' : ' PNGs'} · {plan.width} × {plan.height} px.{' '}
              {video
                ? 'Silent time-lapse with equal time per step and UTC labels.'
                : 'Current view and UTC manifest, no audio or wall clock.'}{' '}
              Max {MAX_FRAMES} frames, {MAX_BYTES / (1024 * 1024)} MiB.
              {!support && ' WebM needs WebCodecs on HTTPS or localhost.'}
            </>
          ) : (
            'Waiting for the canvas…'
          ))}
      </p>
      {status && (
        <DialogShell
          portalContainer={viewport.container}
          theme="dark"
          title={video ? 'Exporting replay video' : 'Exporting replay frames'}
          subtitle="Keep this tab visible at its current size."
          size="md"
          onClose={capture.cancelReplay}
          closeLabel="Close and cancel export"
          footer={<Button onClick={capture.cancelReplay}>Cancel export</Button>}
        >
          <progress
            aria-label="Export progress"
            max={status.total}
            value={status.done}
            className="h-2 w-full accent-primary"
          />
          <p className="text-sm tabular-nums" role="status">
            {status.done === status.total
              ? video
                ? 'Finishing WebM…'
                : 'Packing ZIP…'
              : status.done + 1 + ' of ' + status.total + ' · ' + dateLabel(status.time, 'utc')}
          </p>
        </DialogShell>
      )}
    </SidebarSection>
  )
}
