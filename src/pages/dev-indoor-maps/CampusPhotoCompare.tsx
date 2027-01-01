/**
 * A campus photo against the building model, in the shared picture area (`PhotoStage`). What the building gives it: a
 * running engine, so a drag turns the camera as it goes; the model's silhouette as a clip, for the building without its
 * background; and the walls, windows and rooflines as guides.
 */
import { useCallback, useEffect, useEffectEvent, useId, useMemo, useRef, useState, type ReactNode } from 'react'

import {
  CompareModes,
  CompareSettings,
  DrawnToggle,
  PhotoLightButton,
  PhotoLightFields,
  type SharedCompareMode,
} from '@/components/photo-matching/CompareControls'
import { OutlineGapsKey, OutlineGapsLayer } from '@/components/photo-matching/OutlineGaps'
import { usePhotoComparison, type CompareMode } from '@/components/photo-matching/PhotoComparison'
import type { PhotoScene } from '@/components/photo-matching/photoScene'
import { PhotoStage } from '@/components/photo-matching/PhotoStage'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { FacadeResult, FeatureKind } from '@/lib/photoMatching/facade'
import { bestOutlineGaps, gapsLine, readOutlines, topOfDepth } from '@/lib/photoMatching/outlineGaps'
import { resizedCamera } from '@/lib/photoMatching/surfaceProjection'
import { useRead } from '@/lib/state/web/hooks'
import { storeys } from './campusMarks'
import { frameOver, photoCamera, type Camera as Pose } from './campusPhoto'
import { BuildingOverlay, EdgeLegend, FacadeOverlay, TerrainOverlay } from './CampusPhotoReview'
import { renderPerspective, type Model } from './campusPhotoScene'
import type { Photo } from './campusShot'
import { venueOf, type Storey } from './mapFloors'
import { levelName } from './photos/library'
import { horizonAtom, horizonCheckAtom, horizonCheckIdle, horizonIdle } from './state/web'
import { useGateThen } from './state/gates'
import { ModelView, type RealisticModel } from './walk/ModelPicture'
import { ModelViewOptions } from './walk/ModelViewOptions'
import type { ModelSettingsInUse } from './walk/useModelSettings'

function PhotoImage({ photo, alt }: { photo: Photo; alt: string }) {
  const attach = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img) return
      const url = URL.createObjectURL(photo.blob)
      img.src = url
      return () => URL.revokeObjectURL(url)
    },
    [photo.blob],
  )
  return <img ref={attach} alt={alt} draggable={false} className="block size-full object-contain" />
}

// Keep one engine session alive through every drag and lens change.
function Projection({ pose, model, status }: { pose: Pose; model: Model; status: (note: string) => void }) {
  const host = useRef<HTMLDivElement>(null)
  const display = useRef<ReturnType<typeof renderPerspective>>(undefined)
  const frame = useMemo(() => photoCamera(model, pose), [model, pose])
  const { camera } = frame
  const firstCamera = useEffectEvent(() => camera)
  useEffect(() => {
    if (!host.current) return
    const picture = renderPerspective(host.current, model, firstCamera(), status)
    display.current = picture
    return () => {
      picture.dispose()
      display.current = undefined
    }
  }, [model, status])
  useEffect(() => {
    display.current?.move(camera)
  }, [camera])
  return <div ref={host} className="pointer-events-none absolute" style={frameOver(frame, pose.roll)} />
}

type Extra = 'model' | 'terrain' | 'edges'
/** The walk's model with its rooms and materials, or the closed shells that everything here is measured on. */
export type ModelLook = 'realistic' | 'plain'
const OUTDOORS = 'outdoors'

export function CampusPhotoCompare({
  photo,
  pose,
  model,
  look,
  onLook,
  realistic,
  view,
  floor,
  onFloor,
  adjust,
  result,
  frame,
}: {
  result?: FacadeResult
  /** A panel to put it in, which has the title line that the ways to compare go on. */
  frame?: (modes: ReactNode, body: ReactNode) => ReactNode
  photo: Photo
  pose?: Pose
  model: Model
  look: ModelLook
  onLook: (look: ModelLook) => void
  realistic: RealisticModel
  /** Its light, and what draws it. */
  view: ModelSettingsInUse
  /** Where it was taken: the model's rooms are drawn a floor at a time. */
  floor?: Storey
  onFloor: (floor?: Storey) => void
  adjust: (pose: Pose) => void
}) {
  const [mode, setMode] = useState<SharedCompareMode | Extra>('swipe')
  const [filter, setFilter] = useState<FeatureKind>()
  const [compareGlazing, setCompareGlazing] = useState(false)
  const [engine, setEngine] = useState('')
  const [light, setLight] = useState(false)
  const [showGaps, setShowGaps] = useState(false)
  const compare = usePhotoComparison()
  const terrain = mode === 'terrain'
  const clipId = useId()
  const [buildingsOnly, setBuildingsOnly] = useState(true)
  const [wallsOnly, setWallsOnly] = useState(false)
  const [outlines, setOutlines] = useState(true)
  const [terrainBuildings, setTerrainBuildings] = useState(false)
  const blend = mode === 'blend'
  // From inside there is no outline of the building to cut out.
  const masked = (blend && buildingsOnly && !floor) || (terrain && terrainBuildings)
  const real = look === 'realistic' ? realistic : undefined

  const { lng, lat, altitudeMeters } = pose ?? {}
  const eye = useMemo(
    () => (terrain && lng != null && lat != null && altitudeMeters != null ? { lng, lat, altitudeMeters } : null),
    [terrain, lng, lat, altitudeMeters],
  )
  const { data: profile, error: terrainError } = useRead(eye ? horizonAtom(eye) : horizonIdle)
  const check = useMemo(
    () => (profile && pose ? { profile, pixels: photo.pixels, pose: resizedCamera(pose, photo.pixels) } : null),
    [profile, photo, pose],
  )
  const { data: horizon, error: checkError } = useRead(check ? horizonCheckAtom(check) : horizonCheckIdle)

  const read = useMemo(() => (showGaps ? readOutlines(photo.pixels) : null), [showGaps, photo])
  const gaps = useMemo(() => {
    if (!read || !result || !pose) return null
    const { width, height } = photo.pixels
    return bestOutlineGaps(read, topOfDepth(result.depth, width, height), resizedCamera(pose, photo.pixels))
  }, [read, result, pose, photo])
  const gapScale = photo.width / photo.pixels.width

  // The terrain and edge checks draw lines over the photo alone; the terrain's may bring the building back.
  const stage: CompareMode = masked ? 'blend' : terrain || mode === 'edges' ? 'photo' : mode === 'model' ? 'view' : mode
  const time = photo.exif.takenExactly ?? photo.exif.takenAt ?? undefined
  const { lightFor } = view
  const gateOpen = useGateThen(view.settings.gate, time)
  const sunlight = useMemo(() => lightFor(time), [lightFor, time])
  const scene: PhotoScene = {
    // The plain one is there at once, and stays until the other is built.
    view: !pose ? null : real?.picture ? (
      <ModelView
        picture={real.picture}
        engine={real.engine}
        pose={pose}
        indoors={real.indoors}
        light={sunlight}
        theatre={view.settings.theatre}
        gateOpen={gateOpen}
      />
    ) : (
      <Projection pose={pose} model={model} status={setEngine} />
    ),
    live: true,
    askOnTouch: true,
    camera: pose,
    turn: pose && ((angles) => adjust({ ...pose, ...angles })),
    clip: masked ? 'url(#' + clipId + ')' : undefined,
    guides: pose && (
      <>
        {masked && (
          <BuildingOverlay
            id={clipId}
            pose={pose}
            pixels={photo.pixels}
            result={result}
            wallsOnly={wallsOnly}
            outlines={blend && outlines && compare.opacity > 0}
          />
        )}
        {terrain && <TerrainOverlay pixels={photo.pixels} result={result} horizon={horizon?.lines} />}
        {mode === 'edges' && result && (
          <FacadeOverlay pixels={photo.pixels} result={result} filter={filter} compareGlazing={compareGlazing} />
        )}
        {showGaps && gaps && <OutlineGapsLayer gaps={gaps} size={photo.pixels} scale={gapScale} />}
      </>
    ),
  }
  const modes = pose && (
    <CompareModes<Extra>
      mode={mode}
      onMode={setMode}
      comparison={compare}
      more={[
        { value: 'model', label: 'Model' },
        { value: 'terrain', label: 'Terrain' },
        ...(model.venue === 'main' ? [{ value: 'edges' as const, label: 'Edges' }] : []),
      ]}
    />
  )
  const body = (
    <>
      <PhotoStage
        className="min-h-0 flex-1 bg-muted"
        photo={<PhotoImage photo={photo} alt="Campus reference" />}
        size={photo}
        scene={scene}
        mode={stage}
        comparison={compare}
        label="campus photo"
      />
      {pose && (
        <div className="flex max-h-24 flex-wrap items-center gap-2 overflow-y-auto lg:max-h-40 border-t px-3 py-2 text-xs text-muted-foreground">
          <SegmentedControl<ModelLook>
            label="Model"
            size="sm"
            value={look}
            onChange={onLook}
            options={[
              { value: 'realistic', label: 'Realistic' },
              { value: 'plain', label: 'Plain' },
            ]}
          />
          {look === 'realistic' && (
            <Select value={floor ?? OUTDOORS} onValueChange={(to) => onFloor(storeys.find((storey) => storey === to))}>
              <SelectTrigger className="h-7 w-auto gap-1 px-2 text-xs" aria-label="Where it was taken">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={OUTDOORS}>Outdoors</SelectItem>
                {storeys
                  .filter((storey) => venueOf(storey) === model.venue)
                  .map((storey) => (
                    <SelectItem key={storey} value={storey}>
                      {levelName(storey)}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          )}
          {real && (
            <ModelViewOptions
              model={view}
              time={time}
              indoors={!!floor}
              rooms={real.indoors}
              trouble={real.engineTrouble}
            />
          )}
          {real?.note && <span role="status">{real.note}</span>}
          {mode === 'edges' &&
            (result ? (
              <EdgeLegend
                result={result}
                filter={filter}
                setFilter={setFilter}
                compareGlazing={compareGlazing}
                toggleGlazing={() => setCompareGlazing(!compareGlazing)}
              />
            ) : (
              <span>Waiting for edge analysis…</span>
            ))}
          {terrain && (
            <div className="flex flex-wrap gap-x-3" role="status">
              {result?.lines.some((l) => l.kind === 'roofline') && (
                <span>
                  <span className="font-bold text-teal-700 dark:text-teal-300">━</span> Rooflines
                </span>
              )}
              {terrainError || checkError ? (
                <span>Could not load the terrain skyline.</span>
              ) : !horizon ? (
                <span>Checking terrain…</span>
              ) : (
                <>
                  <span>
                    <span className="font-bold text-amber-700 dark:text-amber-300">━</span> Terrain
                  </span>
                  <span>
                    <span className="font-bold text-amber-700 dark:text-amber-300">┄</span> 25 m tree height estimate
                  </span>
                  <span>
                    {horizon.fit
                      ? horizon.fit.agreeing +
                        ' of ' +
                        horizon.fit.columns +
                        ' skyline columns agree. Verify the roofs too.'
                      : 'No clear skyline match at this angle.'}
                  </span>
                </>
              )}
            </div>
          )}
          {terrain && (
            <DrawnToggle on={terrainBuildings} onChange={setTerrainBuildings}>
              Show buildings
            </DrawnToggle>
          )}
          {blend && !floor && (
            <DrawnToggle on={buildingsOnly} onChange={setBuildingsOnly}>
              Buildings only
            </DrawnToggle>
          )}
          {masked && (
            <DrawnToggle on={wallsOnly} onChange={setWallsOnly}>
              Walls only
            </DrawnToggle>
          )}
          {blend && masked && (
            <DrawnToggle on={outlines} onChange={setOutlines}>
              Outlines
            </DrawnToggle>
          )}
          <CompareSettings comparison={compare} blink={mode === 'blink'} blend={blend || masked} />
          {masked && result && !(wallsOnly ? result.wallSilhouette : result.silhouette).length && (
            <span role="status">No model surfaces in view.</span>
          )}
          <DrawnToggle on={showGaps} onChange={setShowGaps}>
            Roof gaps
          </DrawnToggle>
          <PhotoLightButton comparison={compare} open={light} onOpen={setLight} />
          {light && <PhotoLightFields comparison={compare} />}
          {showGaps && (
            <div className="flex flex-wrap gap-x-4 gap-y-1" role="status">
              {gaps ? (
                <>
                  <OutlineGapsKey />
                  <span className="tabular-nums">{gapsLine(gaps, gapScale)}</span>
                </>
              ) : read?.length === 0 ? (
                'No clear outline against the sky in this photo.'
              ) : !result ? (
                'Checking the roofs…'
              ) : (
                'Too little of the roof is in view to compare.'
              )}
            </div>
          )}
          <span className="min-w-0 flex-1 basis-40">
            {compare.zoomed
              ? 'Drag to pan. Fit to adjust the camera.'
              : mode === 'swipe'
                ? 'Drag the divider to check the roof and wall edges.'
                : mode === 'blink'
                  ? ''
                  : 'Drag the model to adjust the camera. With Shift, the drag rolls it.'}
          </span>
          {!real?.picture && <span className="ml-auto">{engine}</span>}
        </div>
      )}
    </>
  )
  if (frame) return frame(modes, body)
  return (
    <div className="flex size-full min-h-0 flex-col bg-background">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
        <h2 className="text-sm font-semibold max-lg:sr-only">Camera view</h2>
        {modes}
      </div>
      {body}
    </div>
  )
}
