/**
 * The photo against the model view drawn for its camera (satellite imagery seen from that camera), in the shared
 * picture area (`PhotoStage`): swiped, side by side, blended or blinked. The agreement score sits beside it as evidence,
 * never a verdict. Two candidates against each other are `PhotoCandidatePair`.
 *
 * What terrain gives the stage: a still picture a worker draws, so a drag slides it and turns the camera once, on
 * release; the skyline's gaps as guides; and turning only while the camera is being fine-tuned, since a reviewer looks
 * far more often than they correct.
 */
import { useEffect, useState } from 'react'
import { Loader2, SlidersHorizontal, Spline } from 'lucide-react'

import {
  CompareModes,
  CompareSettings,
  DrawnToggle,
  PhotoLightButton,
  PhotoLightFields,
  type SharedCompareMode as Mode,
} from '@/components/photo-matching/CompareControls'
import { OutlineGapsKey, OutlineGapsLayer } from '@/components/photo-matching/OutlineGaps'
import { usePhotoComparison } from '@/components/photo-matching/PhotoComparison'
import type { PhotoScene } from '@/components/photo-matching/photoScene'
import { PhotoStage } from '@/components/photo-matching/PhotoStage'
import { Button } from '@/components/ui/button'
import { bestOutlineGaps, gapsLine, type LinePoint, type OutlineGaps } from '@/lib/photoMatching/outlineGaps'

import { PhotoFineTune, type FineTuneStart, type FineTuneStep } from './PhotoFineTune'
import { photoModelViews, type FieldPhotoState, type ModelViewImage } from './useFieldPhoto'

export function PhotoCompare({ photo, active }: { photo: FieldPhotoState; active: boolean }) {
  const own = photo.own
  const [mode, setMode] = useState<Mode>('swipe')
  const comparison = usePhotoComparison()
  const [light, setLight] = useState(false)
  const [showGaps, setShowGaps] = useState(false)
  const [fineTune, setFineTune] = useState<FineTuneStart | null>(null)
  const [step, setStep] = useState<FineTuneStep>('fine')
  const [previewFailure, setPreviewFailure] = useState<string | null>(null)
  const [retryPreview, setRetryPreview] = useState(0)
  // Reuse an existing model only when it was drawn for this exact pose.
  const { activePoseKey, previewCamera } = photo
  const photoId = own?.id
  const work = photoId ? photo.workFor(photoId) : null
  const fullView = work ? photoModelViews(work).find((model) => model.poseKey === activePoseKey) : undefined
  const currentView = fullView ?? (work?.previewModel?.poseKey === activePoseKey ? work?.previewModel : undefined)
  // The view for the camera as it stands is drawn as soon as it is looked at, with no button: the full one, or the
  // smaller preview while fine-tuning, where the camera moves under the reviewer's hand.
  const tuning = !!fineTune
  const needsView = active && !!activePoseKey && (tuning ? !currentView : !fullView)
  useEffect(() => {
    if (!needsView || !photoId) return
    const controller = new AbortController()
    const timer = window.setTimeout(
      () => {
        void previewCamera(photoId, controller.signal, { full: !tuning }).catch(() => {
          if (!controller.signal.aborted) setPreviewFailure(activePoseKey)
        })
      },
      tuning ? 350 : 60,
    )
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [needsView, tuning, photoId, activePoseKey, previewCamera, retryPreview])
  // The view last shown stays up while the next camera's is drawn (said under it), so the picture never gives way to
  // an empty box between two cameras. It is this photo's: the panel is made again for another photo.
  const [held, setHeld] = useState<ModelViewImage | null>(null)
  if (currentView && held !== currentView) setHeld(currentView)

  const outlines = usePhotoOutlines(photo, active && showGaps)

  if (!own || !work) return null
  const failed = !currentView && !!activePoseKey && previewFailure === activePoseKey
  const view = currentView ?? held ?? work.previewModel ?? photoModelViews(work)[0] ?? null

  // The gaps are of the camera as it stands, so they go while another camera's view is still shown.
  const gaps: OutlineGaps | null =
    outlines.lines && photo.activePose && photo.ownSkyline && currentView
      ? bestOutlineGaps(outlines.lines, photo.ownSkyline, photo.activePose)
      : null
  const scene: PhotoScene = {
    view: view && (
      <img
        src={view.url}
        alt={`Model view at heading ${view.bearing.toFixed(0)}°`}
        className="absolute inset-0 h-full w-full bg-muted"
        draggable={false}
      />
    ),
    live: false,
    camera: currentView ? photo.activePose : null,
    turn: fineTune ? photo.setOwnPose : undefined,
    guides: showGaps && gaps ? <OutlineGapsLayer gaps={gaps} size={own} /> : undefined,
  }
  const shown = {
    swipe: SIDES,
    side: SIDES,
    blend: 'Photo and model',
    blink: comparison.blink ? 'Model view' : 'Photo',
  }

  const fineTuneButton = (
    <Button
      type="button"
      variant={fineTune ? 'secondary' : 'outline'}
      size="sm"
      touchSize="default"
      className="ml-auto"
      aria-expanded={!!fineTune}
      disabled={own.pose.lng == null || own.pose.lat == null}
      onClick={() => {
        setPreviewFailure(null)
        setFineTune(fineTune ? null : { pose: own.pose, sources: own.sources, chosen: own.chosen })
      }}
    >
      <SlidersHorizontal className="size-3.5" />
      {fineTune ? 'Finish fine-tuning' : 'Fine-tune camera'}
    </Button>
  )

  return (
    <section
      className="flex min-h-0 flex-1 flex-col gap-2"
      aria-label="Photo against the model view"
      data-testid="own-photo-compare"
    >
      {/* The picture first, where the photo with its layers stands, so switching between the two moves nothing; how
          to compare, and the camera's fine-tuning, are under it. */}
      <PhotoStage
        className="min-h-[40dvh] flex-1 md:min-h-60"
        photo={<img src={own.src} alt="Your photo" className="absolute inset-0 h-full w-full" draggable={false} />}
        size={own}
        scene={scene}
        mode={mode}
        comparison={comparison}
        label="photo and model view"
        testId="own-photo-compare"
      />
      <div className="flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
        <CompareModes<never> mode={mode} onMode={setMode} comparison={comparison} />
        <CompareSettings comparison={comparison} blink={mode === 'blink'} blend={mode === 'blend'} />
        <PhotoLightButton comparison={comparison} open={light} onOpen={setLight} />
        <DrawnToggle on={showGaps} onChange={setShowGaps}>
          <Spline className="size-3.5" />
          Skyline gaps
        </DrawnToggle>
        {fineTuneButton}
      </div>
      {light && <PhotoLightFields comparison={comparison} />}
      {showGaps && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" role="status">
          {gaps ? (
            <>
              <OutlineGapsKey />
              <span className="tabular-nums">{gapsLine(gaps)}</span>
            </>
          ) : outlines.lines?.length === 0 ? (
            'No skyline could be read in this photo.'
          ) : outlines.failed ? (
            'The photo’s skyline could not be read.'
          ) : (
            'Reading the photo’s skyline…'
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
        <span className="tabular-nums">
          {!view
            ? failed
              ? 'The model view could not be drawn'
              : activePoseKey
                ? 'Drawing the model view for this camera…'
                : 'Waiting for terrain…'
            : !currentView
              ? failed
                ? `The view at heading ${view.bearing.toFixed(2)}°: this camera’s could not be drawn`
                : `The view at heading ${view.bearing.toFixed(2)}° while this camera’s is drawn…`
              : `${shown[mode]} · heading ${view.bearing.toFixed(2)}° · ${fullView ? agreementLabel(view) : 'Preview'}`}
        </span>
        {failed && !fineTune && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => {
              setPreviewFailure(null)
              setRetryPreview((count) => count + 1)
            }}
          >
            Draw it again
          </Button>
        )}
      </div>
      {fineTune && mode !== 'swipe' && (
        <p className="text-xs text-muted-foreground">
          Drag the picture to turn the camera. With Shift, the drag rolls it.
        </p>
      )}
      {fineTune && <PhotoFineTune own={own} photo={photo} start={fineTune} step={step} onStep={setStep} />}
      {fineTune && !currentView && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
          {failed ? (
            <>
              The preview could not be drawn.
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  setPreviewFailure(null)
                  setRetryPreview((count) => count + 1)
                }}
              >
                Retry preview
              </Button>
            </>
          ) : (
            <>
              <Loader2 className="size-3.5 animate-spin" />
              {activePoseKey ? 'Updating the model preview…' : 'Waiting for terrain…'}
            </>
          )}
        </div>
      )}
    </section>
  )
}

function agreementLabel(view: ModelViewImage): string {
  const coverage = `${Math.round(view.coverage * 100)}% ground imagery`
  return Number.isFinite(view.score)
    ? `agreement ${view.score.toFixed(2)} · ${coverage}`
    : `insufficient imagery · ${coverage}`
}

const SIDES = 'Photo and model view'

/** The outlines read in the active photo, once per photo and only while they are asked for. */
function usePhotoOutlines(photo: FieldPhotoState, wanted: boolean) {
  const { own, outlinesOf } = photo
  const [read, setRead] = useState<{ src: string; lines: Array<Array<LinePoint | null>> | null } | null>(null)
  const src = own?.src
  const missing = wanted && !!own && read?.src !== src
  useEffect(() => {
    if (!missing || !own) return
    let live = true
    outlinesOf(own).then(
      (lines) => live && setRead({ src: own.src, lines }),
      () => live && setRead({ src: own.src, lines: null }),
    )
    return () => {
      live = false
    }
    // One read a photo: the reader is made again each render and reads the same pixels.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing, src])
  const mine = read && read.src === src ? read : null
  return { lines: mine?.lines ?? null, failed: !!mine && !mine.lines }
}
