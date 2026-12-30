import { useEffect, useRef, useState } from 'react'
import { Check, Pencil, Presentation, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FormField, FORM_INPUT_CLASS, StyledSelect } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { frames, type FramePreset } from './capture'
import { pens, type Pen, type Stroke } from './ink'
import { CapturePanel, CameraPanel, PresentationActions, section } from './Panels'
import { Overlay } from './Overlay'
import { ReplayPanel } from './ReplayPanel'
import { mapCaptureIssue } from './replayPlan'
import type { PresentationOptions, Scene } from './types'
import { useCapture } from './useCapture'
import { useTour } from './useTour'

// Loading via an anonymous image ensures a provider that does not grant CORS
// cannot taint the exported canvas. Discard any result for a previous product.
function useProviderLegend(url?: string) {
  const [result, setResult] = useState<{ url: string; image: HTMLImageElement | null }>()
  useEffect(() => {
    if (!url) return
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => setResult({ url, image })
    image.onerror = () => setResult({ url, image: null })
    image.src = url
    return () => {
      image.onload = image.onerror = null
    }
  }, [url])
  if (!url) return {}
  if (result?.url !== url) return { legendNote: 'The provider legend is still loading.' }
  if (!result.image) return { legendNote: 'The provider legend could not load. Exports will omit it.' }
  return { providerLegend: result.image }
}

export function usePresentation(options: PresentationOptions) {
  const { mode, map } = options
  const [headline, setHeadline] = useState('')
  const [placement, setPlacement] = useState<Scene['placement']>('upper')
  const [clock, setClock] = useState<Scene['clock']>('off')
  const [preset, setPreset] = useState<FramePreset>('screen')
  const [label, setLabel] = useState('')
  const [pen, setPen] = useState<Pen>('arrow')
  const [drawingMode, setDrawingMode] = useState<PresentationOptions['mode'] | null>(null)
  const [marked, setMarked] = useState<Record<PresentationOptions['mode'], Stroke[]>>({ map: [], storm: [] })
  const strokes = marked[mode]
  const drawing = drawingMode === mode
  const inkRef = useRef<HTMLCanvasElement>(null)
  const { providerLegend, legendNote } = useProviderLegend(
    mode === 'map' && !options.legend ? options.legendUrl : undefined,
  )
  const camera = useTour(options)
  const scene: Scene = {
    ...options,
    providerLegend,
    headline: camera.caption || headline,
    placement,
    clock,
    preset,
    marked: drawing || strokes.length > 0,
  }
  const capture = useCapture(scene, inkRef)
  const recording = capture.recordingSince !== null
  const aspectRatio = preset === 'screen' ? undefined : frames[preset].width / frames[preset].height
  const needsProfile = !!options.replay?.layers.singleProfile && !options.replay.layers.volume
  const ready = mode === 'storm' ? !needsProfile && options.volumeTime !== null : !!map
  const mapIssue = mode === 'map' && scene.replay ? mapCaptureIssue(scene.replay) : ''
  const captureReady = ready && !mapIssue

  const done = () => setDrawingMode(null)
  function resetScene() {
    camera.stopTour()
    capture.cancelReplay()
    capture.stopRecording()
    done()
    setMarked({ map: [], storm: [] })
    setHeadline('')
    setLabel('')
  }
  const update = (next: Stroke[]) => setMarked({ ...marked, [mode]: next })
  const undo = () => update(strokes.slice(0, -1))

  useEffect(() => {
    if (!drawing) return
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setDrawingMode(null)
    }
    window.addEventListener('keydown', escape, true)
    return () => {
      window.removeEventListener('keydown', escape, true)
      setDrawingMode(null)
    }
  }, [drawing])

  const controls = (
    <div data-weather-presentation-controls="">
      <Button
        size="sm"
        className="w-full bg-[var(--ws-accent)] text-slate-950 hover:bg-cyan-200"
        disabled={needsProfile}
        onClick={options.onPresent}
      >
        <Presentation /> Present this scene
      </Button>
      <SidebarSection className={section} headingLevel={3} title="On screen">
        <FormField label="Headline">
          <input
            className={FORM_INPUT_CLASS}
            maxLength={80}
            value={headline}
            placeholder={options.title}
            onChange={(event) => setHeadline(event.target.value)}
          />
        </FormField>
        <SegmentedControl
          label="Title placement"
          size="sm"
          value={placement}
          onChange={setPlacement}
          options={[
            { value: 'upper', label: 'Top left' },
            { value: 'lower', label: 'Lower third' },
          ]}
        />
        <FormField label="Current clock" group>
          <SegmentedControl
            label="Current clock"
            size="sm"
            value={clock}
            onChange={setClock}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'utc', label: 'UTC' },
              { value: 'both', label: 'UTC + local' },
            ]}
          />
        </FormField>
      </SidebarSection>

      <CapturePanel
        capture={capture}
        ready={captureReady}
        preset={preset}
        setPreset={setPreset}
        legendNote={needsProfile ? 'Load 3D humidity for this time to present or export.' : mapIssue || legendNote}
      />
      {scene.replay && <ReplayPanel scene={scene} capture={capture} locked={drawing || camera.touring} />}

      <SidebarSection
        className={section}
        title="Annotate"
        headingLevel={3}
        actions={
          <>
            <TextButton tone="muted" disabled={!strokes.length} onClick={undo}>
              <Undo2 className="size-3.5" />
              Undo
            </TextButton>
            <TextButton tone="muted" disabled={!strokes.length} onClick={() => update([])}>
              Clear
            </TextButton>
          </>
        }
      >
        <div className="flex items-center gap-2">
          <StyledSelect
            aria-label="Drawing tool"
            className={FORM_INPUT_CLASS}
            value={pen}
            onChange={(event) => {
              setPen(event.target.value as Pen)
              if (event.target.value === 'label' && !label.trim()) done()
            }}
          >
            {Object.entries(pens).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </StyledSelect>
          <Button
            variant={drawing ? 'default' : 'outline'}
            size="sm"
            disabled={!ready || (pen === 'label' && !label.trim() && !drawing)}
            aria-pressed={drawing}
            onClick={() => {
              camera.stopTour()
              setDrawingMode(drawing ? null : mode)
            }}
          >
            {drawing ? (
              <>
                <Check /> Done
              </>
            ) : (
              <>
                <Pencil /> {pen === 'label' ? 'Place' : 'Draw'}
              </>
            )}
          </Button>
        </div>
        {pen === 'label' && (
          <FormField label="Label text">
            <input
              className={FORM_INPUT_CLASS}
              maxLength={48}
              value={label}
              onChange={(event) => {
                setLabel(event.target.value)
                if (!event.target.value.trim()) done()
              }}
            />
          </FormField>
        )}
        <p className="text-[11px] leading-4 text-muted-foreground">
          {pen === 'label'
            ? 'Click the scene to place your label.'
            : mode === 'map'
              ? 'Drag to mark the map. Marks stay at their coordinates.'
              : 'Marks stay on screen as the storm rotates.'}
          {pen !== 'pen' && pen !== 'arrow' && pen !== 'label' && ' Reverse the stroke to flip the symbols.'}
        </p>
      </SidebarSection>

      <CameraPanel camera={camera} ready={ready} done={done} />
    </div>
  )

  const overlay = (
    <Overlay
      scene={scene}
      inkRef={inkRef}
      map={mode === 'map' ? map : null}
      drawing={drawing}
      pen={pen}
      label={label}
      captureActions={<PresentationActions capture={capture} camera={camera} ready={captureReady} done={done} />}
      error={capture.error || camera.error || mapIssue}
      strokes={strokes}
      onAdd={(stroke) => update([...strokes, stroke])}
      undo={undo}
      done={done}
      microphone={capture.microphone}
      recordingSince={capture.recordingSince}
      stopRecording={capture.stopRecording}
      touring={camera.touring}
      stopTour={camera.stopTour}
    />
  )

  const hasEdits = !!(headline || label || drawing || marked.map.length || marked.storm.length || camera.touring)
  return {
    controls,
    overlay,
    recording,
    exporting: capture.saving || recording || capture.outputOpen,
    hasEdits,
    aspectRatio,
    resetScene,
    stopTour: camera.stopTour,
    stopRecording: capture.stopRecording,
  }
}
