import { useCallback, useEffect, useEffectEvent, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Camera, ScanLine, SlidersHorizontal, Images, RotateCcw } from 'lucide-react'
import { MapSectionLayout, MAP_SIDEBAR_CLASS } from '@/components/layout/MapSectionLayout'
import { Button, buttonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { FileButton } from '@/components/ui/file-button'
import { MapSidebarShell, SidebarSection, InlineAlert } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ZoomPan } from '@/components/ui/zoom-pan'
import { useRead } from '@/lib/state/web/hooks'
import { downloadText } from '@/lib/download'
import { cameraFile, matchedCameraNamesPhoto, type MatchedCamera } from '@/lib/photoMatching/matchedCamera'
import { alignPixel } from '@/lib/photoMatching/skylineAlign'
import { PhotoDivider, usePhotoComparison, type CompareMode } from '@/lib/photoMatching/PhotoComparison'
import type { BuildingSearch, BuildingView } from '@/lib/photoMatching/buildingFit'
import {
  cameraFromEye,
  campusViewInRange,
  photoCamera,
  type Camera as Pose,
  type Picture,
  type Spot,
} from './campusPhoto'
import { photoModel, renderPerspective, type Model } from './campusPhotoScene'
import { savedCamerasAtom, buildingSearchAtom, campusPhotoAtom, groundAtom } from './state/web'
import type { GroundHeight } from './campusGround'
import type { Venue } from './mapFloors'
import { belowToolbar } from './mobileToolbar'
import { ToggleRow } from '@/components/ui/toggle-row'
import { edgeReview, compareReviews, type EdgeReview } from '@/lib/photoMatching/edgeReview'
import type { FacadeResult, FeatureKind } from '@/lib/photoMatching/facade'
import { resizedCamera } from '@/lib/photoMatching/surfaceProjection'
import { CampusPhotoPlan } from './CampusPhotoPlan'
import { campusPhotoEdges } from './campusPhotoEdges'
import { BuildingOverlay, EdgeLegend, FacadeOverlay, Neighbours, TerrainOverlay } from './CampusPhotoReview'
import type { OverlapRequest } from './campusOverlap'
import {
  facadeAtom,
  facadeIdle,
  wallAtom,
  wallIdle,
  horizonAtom,
  horizonIdle,
  horizonCheckAtom,
  horizonCheckIdle,
} from './state/web'
import { WindowComparisonDialog } from './WindowComparisonDialog'
import CampusPhotoDialog from './CampusPhotoDialog'

type Photo = Picture & { blob: Blob; pixels: ImageData }
type Shot = {
  file: File
  saved?: MatchedCamera
  photo?: Photo
  error?: string
  request?: BuildingSearch
  candidates?: BuildingView[]
  selection?: number
  pose?: Pose
  checked?: Pose
  review?: EdgeReview
  source?: 'overlap' | 'edges' | 'saved' | 'GPS' | 'adjusted' | 'points' | 'outline'
}
type Change = (patch: Partial<Shot>) => void
const spot = (pose: Pick<Pose, 'lng' | 'lat' | 'altitudeMeters'>): Spot => ({
  lng: pose.lng,
  lat: pose.lat,
  elevation: pose.altitudeMeters,
})
const viewPose = (model: Model, photo: Photo, v: BuildingView) => cameraFromEye(photo, model.at(...v.eye), v)

function search(model: Model, photo: Photo, eye: Spot, picked: boolean, pose?: Pose): BuildingSearch {
  const { positions, indices } = model.drawing
  return {
    mesh: { positions, indices, base: model.base },
    eye: model.point(eye),
    pixels: photo.pixels,
    picked,
    exif: photo.exif,
    seed: pose && { bearing: pose.bearing, hfov: pose.hfov },
  }
}

// Sample a bounded grid around the selected exterior. These are search
// origins only. The user must explicitly choose a view before it gets a pin.
function surveyEyes(model: Model, ground?: GroundHeight) {
  const { positions } = model.drawing
  let west = Infinity,
    north = Infinity,
    east = -Infinity,
    south = -Infinity
  for (let i = 0; i < positions.length; i += 3) {
    west = Math.min(west, positions[i])
    east = Math.max(east, positions[i])
    north = Math.min(north, positions[i + 2])
    south = Math.max(south, positions[i + 2])
  }
  const cell = Math.max(12, (east - west + 80) / 21, (south - north + 80) / 21)
  const eyes: BuildingSearch['eye'][] = []
  for (let x = west - 40; x < east + 40; x += cell)
    for (let z = north - 40; z < south + 40; z += cell) {
      const { lng, lat } = model.at(x, model.base, z)
      const elevation = ground?.([lng, lat])
      if (elevation === null) continue
      eyes.push([x, (elevation ?? model.base) + 1.6, z])
    }
  return eyes
}

function LoadShot({
  file,
  saved,
  model,
  ground,
  change,
}: {
  file: File
  saved?: MatchedCamera
  model: Model
  ground?: GroundHeight
  change: Change
}) {
  const { data, error } = useRead(campusPhotoAtom(file))
  const done = useEffectEvent((photo: Photo) => {
    if (saved) {
      change({ photo, pose: cameraFromEye(photo, spot(saved), saved), source: 'saved' })
      return
    }
    const gps = photo.exif.position
    if (gps) {
      const eye = { ...gps, elevation: (ground?.([gps.lng, gps.lat]) ?? model.base) + 1.6 }
      const [x, , z] = model.point(eye)
      if (Math.hypot(x, z) < 270) {
        change({ photo, pose: cameraFromEye(photo, eye), source: 'GPS', request: search(model, photo, eye, false) })
        return
      }
    }
    if (!gps && Math.min(photo.pixels.width, photo.pixels.height) >= 40) {
      const request = search(model, photo, model.at(0, model.base + 1.6, 0), false)
      change({ photo, request: { ...request, survey: surveyEyes(model, ground) } })
    } else change({ photo })
  })
  const failed = useEffectEvent((message: string) => change({ error: message }))
  useEffect(() => {
    if (data) done(data)
    else if (error) failed(error)
  }, [data, error])
  return null
}

function SearchShot({
  request,
  model,
  photo,
  change,
}: {
  request: BuildingSearch
  model: Model
  photo: Photo
  change: Change
}) {
  const { data, error } = useRead(buildingSearchAtom(request))
  const done = useEffectEvent((candidates: BuildingView[], message?: string) => {
    const first = request.survey ? undefined : candidates[0]
    change({
      request: undefined,
      candidates,
      error: message,
      ...(first ? { pose: viewPose(model, photo, first), selection: 0, source: 'outline' } : { selection: undefined }),
    })
  })
  useEffect(() => {
    if (data) done(data)
    else if (error) done([], error)
  }, [data, error])
  return null
}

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
  const { scale, camera } = useMemo(() => photoCamera(model, pose), [model, pose])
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
  return (
    <div
      ref={host}
      className="pointer-events-none absolute left-1/2 top-1/2"
      style={{
        width: scale * 100 + '%',
        height: scale * 100 + '%',
        transform: 'translate(-50%, -50%) rotate(' + pose.roll + 'deg)',
      }}
    />
  )
}

function Comparison({
  photo,
  pose,
  model,
  adjust,
  result,
}: {
  result?: FacadeResult
  photo: Photo
  pose?: Pose
  model: Model
  adjust: (pose: Pose) => void
}) {
  const [mode, setMode] = useState<Exclude<CompareMode, 'side'> | 'model' | 'edges' | 'terrain'>('swipe')
  const [filter, setFilter] = useState<FeatureKind>()
  const [compareGlazing, setCompareGlazing] = useState(false)
  const [engine, setEngine] = useState('')
  const [zoom, setZoom] = useState(1)
  const compare = usePhotoComparison()
  const grab = useRef<{ x: number; y: number; pose: Pose }>(undefined)
  const terrain = mode === 'terrain'
  const clipId = useId()
  const [buildingsOnly, setBuildingsOnly] = useState(true)
  const [wallsOnly, setWallsOnly] = useState(false)
  const [outlines, setOutlines] = useState(true)
  const [terrainBuildings, setTerrainBuildings] = useState(false)
  const blend = mode === 'blend'
  const masked = (blend && buildingsOnly) || (terrain && terrainBuildings)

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
  const steer = zoom <= 1.001 && (mode === 'model' || mode === 'blend' || mode === 'edges' || terrain) && !!pose
  const ratio = photo.width / photo.height
  return (
    <div className="flex size-full min-h-0 flex-col bg-background">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
        <h2 className="text-sm font-semibold">Camera view</h2>
        {pose && (
          <SegmentedControl
            label="Compare photo and building"
            size="sm"
            value={mode}
            fullWidth={false}
            onChange={setMode}
            options={[
              { value: 'swipe', label: 'Swipe' },
              { value: 'blend', label: 'Blend' },
              { value: 'blink', label: 'Blink' },
              { value: 'model', label: 'Model' },
              { value: 'terrain', label: 'Terrain' },
              ...(model.venue === 'main' ? [{ value: 'edges' as const, label: 'Edges' }] : []),
            ]}
          />
        )}
      </div>
      <ZoomPan className="min-h-0 flex-1 bg-muted" label="campus photo" onScaleChange={setZoom}>
        <div className="flex size-full items-center justify-center [container-type:size]">
          <div
            className="relative max-h-full w-full overflow-hidden"
            style={{ aspectRatio: ratio, maxWidth: 'min(100%, ' + ratio * 100 + 'cqh)' }}
          >
            <div
              className={steer ? 'absolute inset-0 cursor-grab touch-none active:cursor-grabbing' : 'absolute inset-0'}
              onPointerDown={(e) => {
                if (!pose || !steer || !e.isPrimary || e.button !== 0) return
                e.currentTarget.setPointerCapture(e.pointerId)
                grab.current = { x: e.clientX, y: e.clientY, pose }
              }}
              onPointerMove={(e) => {
                const from = grab.current
                if (!from || !e.isPrimary || !steer) return
                const p = from.pose,
                  r = e.currentTarget.getBoundingClientRect()
                const point = (x: number, y: number) => ({
                  x: ((x - r.left) * p.width) / r.width,
                  y: ((y - r.top) * p.height) / r.height,
                })
                const angles = alignPixel(p, point(from.x, from.y), point(e.clientX, e.clientY))
                if (angles) adjust({ ...p, ...angles })
              }}
              onLostPointerCapture={() => {
                grab.current = undefined
              }}
            >
              <div
                className={
                  mode === 'swipe' && pose && zoom <= 1.001
                    ? 'absolute inset-0 cursor-ew-resize touch-none'
                    : 'absolute inset-0'
                }
                {...compare.bindings(
                  mode === 'model' || mode === 'edges' || mode === 'terrain' ? 'blend' : mode,
                  !!pose,
                  zoom > 1.001,
                )}
              >
                <PhotoImage photo={photo} alt="Campus reference" />
                {pose && (
                  <div
                    className="pointer-events-none absolute inset-0 overflow-hidden"
                    style={
                      masked
                        ? { ...compare.layerStyle('blend'), clipPath: 'url(#' + clipId + ')' }
                        : mode === 'edges' || terrain
                          ? { opacity: 0 }
                          : mode === 'model'
                            ? {}
                            : compare.layerStyle(mode)
                    }
                  >
                    <Projection pose={pose} model={model} status={setEngine} />
                  </div>
                )}
                {pose && masked && (
                  <BuildingOverlay
                    id={clipId}
                    pose={pose}
                    pixels={photo.pixels}
                    result={result}
                    wallsOnly={wallsOnly}
                    outlines={blend && outlines && compare.opacity > 0}
                  />
                )}
                {pose && terrain && <TerrainOverlay pixels={photo.pixels} result={result} horizon={horizon?.lines} />}
                {pose && mode === 'edges' && result && (
                  <FacadeOverlay
                    pixels={photo.pixels}
                    result={result}
                    filter={filter}
                    compareGlazing={compareGlazing}
                  />
                )}
                {pose && mode === 'swipe' && <PhotoDivider {...compare} />}
              </div>
            </div>
          </div>
        </div>
      </ZoomPan>
      {pose && (
        <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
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
            <Button
              size="xs"
              variant={terrainBuildings ? 'default' : 'outline'}
              aria-pressed={terrainBuildings}
              onClick={() => setTerrainBuildings(!terrainBuildings)}
            >
              Show buildings
            </Button>
          )}
          {blend && (
            <Button
              size="xs"
              variant={buildingsOnly ? 'default' : 'outline'}
              aria-pressed={buildingsOnly}
              onClick={() => setBuildingsOnly(!buildingsOnly)}
            >
              Buildings only
            </Button>
          )}
          {masked && (
            <Button
              size="xs"
              variant={wallsOnly ? 'default' : 'outline'}
              aria-pressed={wallsOnly}
              onClick={() => setWallsOnly(!wallsOnly)}
            >
              Walls only
            </Button>
          )}
          {blend && buildingsOnly && (
            <Button
              size="xs"
              variant={outlines ? 'default' : 'outline'}
              aria-pressed={outlines}
              onClick={() => setOutlines(!outlines)}
            >
              Outlines
            </Button>
          )}
          {(blend || masked) && (
            <NumericRangeField
              className="w-44"
              label="Model opacity"
              unit="%"
              value={compare.opacity}
              onChange={compare.setOpacity}
            />
          )}
          {masked && result && !(wallsOnly ? result.wallSilhouette : result.silhouette).length && (
            <span role="status">No model surfaces in view.</span>
          )}
          {mode === 'blink' && (
            <Button
              size="sm"
              variant="outline"
              onPointerDown={() => compare.setBlink(true)}
              onPointerUp={() => compare.setBlink(false)}
              onPointerLeave={() => compare.setBlink(false)}
            >
              Hold for model (B)
            </Button>
          )}
          <span>
            {zoom > 1.001
              ? 'Drag to pan. Fit to adjust the camera.'
              : steer
                ? 'Drag the model to adjust the camera.'
                : mode === 'swipe'
                  ? 'Drag the divider to check the roof and wall edges.'
                  : ''}
          </span>
          <span className="ml-auto">{engine}</span>
        </div>
      )}
    </div>
  )
}

function Controls({ shot, model, change, manual }: { shot: Shot; model: Model; change: Change; manual: () => void }) {
  const { pose, photo, candidates, selection, source } = shot
  if (!photo) return null
  const chosen = selection === undefined ? undefined : candidates?.[selection]
  function adjust(p: Pose) {
    change({ pose: p, request: undefined, source: 'adjusted' })
  }
  const [x, h, z] = pose ? model.point(spot(pose)) : [0, 0, 0]
  function move(a: number, b: number, c: number) {
    if (pose) adjust(cameraFromEye(photo!, model.at(a, b, c), pose))
  }
  function range(label: string, value: number, min: number, max: number, onChange: (x: number) => void, unit = '°') {
    return (
      <NumericRangeField
        label={label}
        value={value}
        min={min}
        max={max}
        step={0.1}
        display={value.toFixed(1) + unit}
        onChange={onChange}
      />
    )
  }
  return (
    <>
      <SidebarSection title="Building match" icon={ScanLine} className="space-y-2">
        {shot.request ? (
          <p role="status" className="text-sm">
            {shot.request.survey ? 'Searching the model for possible views…' : 'Searching nearby rooflines and walls…'}
          </p>
        ) : !pose ? (
          <p className="text-sm">
            {candidates?.length
              ? 'No GPS. These are possible views across the model. Check a view or click the actual camera location.'
              : 'Choose a starting point on the model. The image has no location near this building.'}
          </p>
        ) : null}
        {!!candidates?.length && (
          <div className="flex flex-wrap gap-1">
            {candidates.map((v, i) => (
              <Button
                size="xs"
                key={i}
                variant={i === selection && source === 'outline' ? 'default' : 'outline'}
                onClick={() =>
                  change({ selection: i, pose: viewPose(model, photo, v), source: 'outline', request: undefined })
                }
              >
                View {i + 1}
              </Button>
            ))}
          </div>
        )}
        {chosen && source === 'outline' && (
          <p className="text-xs" role="status">
            {chosen.matched / chosen.columns < 0.55 ? 'Weak match. Check the camera. ' : 'Suggested view. '}
            {chosen.matched} of {chosen.columns} roofline samples agree. Median difference{' '}
            {Math.round((chosen.error * photo.width) / photo.pixels.width)} px. Verify the walls independently.
          </p>
        )}
        {source === 'overlap' && (
          <p className="text-xs">Estimated from overlapping photos. Check the building edges.</p>
        )}
        {source === 'edges' && <p className="text-xs">Refined against visible model edges. Check the result.</p>}
        {source === 'adjusted' && <p className="text-xs">Camera adjusted by hand.</p>}
        {source === 'saved' && <p className="text-xs">Saved camera. Check the landmarks before using this estimate.</p>}
        {source === 'points' && <p className="text-xs">Camera fitted to your landmarks.</p>}
        {candidates?.length === 0 && !shot.request && (source === 'GPS' || source === 'adjusted' || !pose) && (
          <p className="text-xs">No reliable outline found. Use landmarks or adjust the camera.</p>
        )}
        <div className="flex flex-wrap gap-2">
          {pose && (
            <Button
              variant="outline"
              size="xs"
              disabled={!!shot.request}
              onClick={() => change({ request: search(model, photo, spot(pose), true, pose), error: undefined })}
            >
              Search here
            </Button>
          )}
          <Button variant="outline" size="xs" onClick={manual}>
            Match landmarks
          </Button>
        </div>
      </SidebarSection>
      {pose && (
        <SidebarSection title="Camera" icon={SlidersHorizontal} className="space-y-2">
          {range('Heading', pose.bearing, 0, 360, (bearing) => adjust({ ...pose, bearing }))}
          {range('Pitch', pose.pitch, -85, 85, (pitch) => adjust({ ...pose, pitch }))}
          {range('Roll', pose.roll, -45, 45, (roll) => adjust({ ...pose, roll }))}
          {range('Horizontal field of view', pose.hfov, 10, 145, (hfov) =>
            adjust(cameraFromEye(photo, spot(pose), { ...pose, hfov })),
          )}
          {range(
            'Elevation',
            h,
            Math.min(h, model.base - 15),
            h > model.base + 45 || Math.hypot(x, z) > 400 ? Math.max(h, model.base + 300) : model.base + 45,
            (v) => move(x, v, z),
            ' m',
          )}
          <p className="text-xs text-muted-foreground">
            Estimated position · {pose.lat.toFixed(6)}, {pose.lng.toFixed(6)}
          </p>
          <div className="flex flex-wrap gap-2">
            {chosen && (
              <Button
                size="xs"
                variant="outline"
                onClick={() => change({ pose: viewPose(model, photo, chosen), source: 'outline', request: undefined })}
              >
                <RotateCcw /> Reset view
              </Button>
            )}
            <CopyButton
              className={buttonVariants({ variant: 'outline', size: 'xs' })}
              text={() => cameraFile([{ name: shot.file.name, pose }])}
            >
              Copy estimate
            </CopyButton>
          </div>
        </SidebarSection>
      )}
    </>
  )
}

function LoadCameras({ file, apply }: { file: File; apply: (views: MatchedCamera[], error?: string) => void }) {
  const { data, error } = useRead(savedCamerasAtom(file))
  const done = useEffectEvent(apply)
  useEffect(() => {
    if (data) done(data)
    else if (error) done([], error)
  }, [data, error])
  return null
}

function Workspace({
  model,
  ground,
  shots,
  setShots,
  chooser,
  cameraFileToOpen,
  openCameras,
}: {
  cameraFileToOpen?: File
  openCameras: (file?: File) => void
  model: Model
  ground?: GroundHeight
  shots: Shot[]
  setShots: React.Dispatch<React.SetStateAction<Shot[]>>
  chooser: ReactNode
}) {
  const [index, select] = useState(0)
  const [wall, setWall] = useState<Spot>()
  const [project, setProject] = useState<Pose>()
  const [overlap, setOverlap] = useState<OverlapRequest>()
  const [windows, setWindows] = useState(false)
  const [manual, setManual] = useState(false)
  const [message, setMessage] = useState('')
  const estimates = shots.flatMap((s) => (s.pose ? [{ name: s.file.name, pose: s.pose }] : []))
  function restore(views: MatchedCamera[], error?: string) {
    openCameras(undefined)
    if (error) {
      setMessage(error)
      return
    }
    const updates = new Map<number, MatchedCamera>()
    for (const view of views) {
      const matching = shots.flatMap(({ file }, i) => (matchedCameraNamesPhoto(view, file.name) ? [i] : []))
      const i = view.photoName === null && shots.length === 1 ? 0 : matching.length === 1 ? matching[0] : -1
      if (i < 0) continue
      const eye = spot(view)
      const [x, h, z] = model.point(eye)
      if (!campusViewInRange([x, h, z], model.base, view)) continue
      updates.set(i, view)
    }
    if (updates.size) {
      setOverlap(undefined)
      setProject(undefined)
      setShots((current) =>
        current.map((s, i) => {
          const saved = updates.get(i)
          if (!saved) return s
          if (!s.photo) return { ...s, saved }
          return {
            ...s,
            checked: undefined,
            pose: cameraFromEye(s.photo, spot(saved), saved),
            source: 'saved',
            request: undefined,
          }
        }),
      )
    }
    setMessage(
      updates.size === views.length
        ? ''
        : 'Some cameras did not match a unique photo name and the selected campus area.',
    )
  }
  const active = shots[index]
  const change = (i: number) => (patch: Partial<Shot>) =>
    setShots((current) =>
      current.map((s, j) =>
        i === j ? { ...s, ...(patch.pose || patch.request ? { checked: undefined } : {}), ...patch } : s,
      ),
    )
  const update = change(index)
  const jobs = shots
    .map((shot, i) => ({ shot, i }))
    .filter(({ shot }) => shot.request || (!shot.error && !shot.photo))
    .slice(0, 2)
  const pose = active?.pose
  const photo = active?.photo
  const landmarks = useMemo(() => {
    const layer = (name: 'edges' | 'revit') =>
      model.venue === 'main'
        ? campusPhotoEdges(name).map((e) => ({ ...e, a: model.fromModel(e.a), b: model.fromModel(e.b) }))
        : []
    return { edges: layer('edges'), reference: layer('revit') }
  }, [model])
  const mesh = useMemo(() => ({ positions: model.drawing.positions, indices: model.drawing.indices }), [model])
  const windowRequest = useMemo(() => {
    if (!windows) return
    const frames = shots.flatMap(({ pose, photo, request }, i) =>
      pose && photo && !request
        ? [
            {
              photo: i + 1,
              pixels: photo.pixels,
              view: { eye: model.point(spot(pose)), pose: resizedCamera(pose, photo.pixels) },
            },
          ]
        : [],
    )
    return { mesh, ...landmarks, frames }
  }, [windows, mesh, model, landmarks, shots])
  const pending = active?.request
  const analysis = useMemo(
    () =>
      pose && photo && !pending
        ? {
            mesh,
            ...landmarks,
            pixels: photo.pixels,
            view: { eye: model.point(spot(pose)), pose: resizedCamera(pose, photo.pixels) },
          }
        : null,
    [mesh, landmarks, model, pose, photo, pending],
  )
  const { data: result, error: analysisError } = useRead(analysis ? facadeAtom(analysis) : facadeIdle)
  const wallRequest = useMemo(
    () =>
      wall
        ? {
            mesh,
            point: model.point(wall),
            views: shots.map((s) =>
              s.pose && s.photo && !s.request
                ? { eye: model.point(spot(s.pose)), pose: resizedCamera(s.pose, s.photo.pixels) }
                : null,
            ),
          }
        : null,
    [wall, mesh, model, shots],
  )
  const coverage = useRead(wallRequest ? wallAtom(wallRequest) : wallIdle)
  const checked = !!pose && active.checked === pose
  const evidence = useMemo(
    () => compareReviews(shots.map((s) => (s.checked && s.checked === s.pose ? s.review : undefined))),
    [shots],
  )
  const texture = useMemo(
    () => (checked && pose === project && result && photo ? { depth: result.depth, pixels: photo.pixels } : undefined),
    [project, pose, result, photo, checked],
  )
  const found = useMemo(() => result?.depth.some((d) => d > 0), [result])
  function matchOthers() {
    if (!pose || !photo || !result || !checked) return
    const targets = shots.flatMap((s, i) => {
      if (i === index || !s.photo) return []
      const hfov = s.photo.exif.fov?.horizontal ?? pose.hfov
      return [{ i, pixels: s.photo.pixels, pose: s.pose ?? cameraFromEye(s.photo, spot(pose), { ...pose, hfov }) }]
    })
    setOverlap({
      reference: { i: index, pixels: photo.pixels, pose },
      targets,
      origin: model.origin,
      eye: model.point(spot(pose)),
      depth: result.depth,
    })
  }
  function place(spot: Spot, onBuilding: boolean) {
    if (!photo) return
    const eye = {
      ...spot,
      elevation: (onBuilding ? spot.elevation : (ground?.([spot.lng, spot.lat]) ?? model.base)) + 1.6,
    }
    update({
      pose: cameraFromEye(photo, eye, pose),
      source: 'adjusted',
      error: undefined,
      request: pose ? undefined : search(model, photo, eye, true),
    })
  }
  const sidebar = (
    <MapSidebarShell
      title="Campus photos"
      icon={Camera}
      className={MAP_SIDEBAR_CLASS}
      subtitle="UNBC · Camera matching"
      back={
        <Button variant="ghost" size="icon-xs" asChild>
          <Link to="?" aria-label="Back to campus map">
            <ArrowLeft />
          </Link>
        </Button>
      }
    >
      <SidebarSection className="space-y-2">
        {chooser}
        <p className="text-xs text-muted-foreground">Photos stay in this tab. Saved cameras include locations.</p>
      </SidebarSection>
      {!!shots.length && (
        <SidebarSection title={'Photos · ' + shots.length} icon={Images}>
          <div className="grid grid-cols-4 gap-1">
            {shots.map(({ photo, request, error }, i) => (
              <Button
                key={i}
                aria-label={'Photo ' + (i + 1)}
                aria-pressed={index === i}
                title={shots[i].file.name}
                variant={index === i ? 'default' : 'outline'}
                size="lg"
                className="relative overflow-hidden p-0.5"
                onClick={() => select(i)}
              >
                {photo && <PhotoImage photo={photo} alt="" />}
                <span className="absolute bottom-0 left-0 rounded-tr bg-background/90 px-1 text-xs text-foreground">
                  {i + 1}
                  {error ? ' !' : request || !photo ? ' …' : ''}
                </span>
              </Button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {model.venue === 'main' && shots.length > 1 && (
              <Button
                size="xs"
                variant="outline"
                disabled={!!cameraFileToOpen || estimates.length < 2 || !!jobs.length}
                onClick={() => setWindows(true)}
              >
                Compare windows
              </Button>
            )}
            <FileButton
              size="xs"
              label="Load camera estimates"
              accept=".json,application/json"
              disabled={!!cameraFileToOpen || !!jobs.length}
              onFiles={([file]) => openCameras(file)}
            >
              Open cameras
            </FileButton>
            <Button
              size="xs"
              variant="outline"
              disabled={!!cameraFileToOpen || !estimates.length || !!jobs.length}
              onClick={() => downloadText(cameraFile(estimates), 'campus-cameras.json', 'application/json')}
            >
              Save cameras
            </Button>
          </div>
          {message && (
            <p className="mt-2 text-xs" role="status">
              {message}
            </p>
          )}
        </SidebarSection>
      )}
      {evidence.frames.length > 0 && (
        <SidebarSection title="Edge review" className="space-y-1">
          <p className="text-xs">
            {evidence.frames.length === 1
              ? 'Check another viewpoint to compare discrepancies.'
              : evidence.repeated.length +
                ' model elements and ' +
                evidence.photoOnly.length +
                ' photo edges flagged across checked views.'}
          </p>
          <Button
            size="xs"
            variant="outline"
            onClick={() =>
              downloadText(JSON.stringify(evidence, null, 2), 'campus-edge-review.json', 'application/json')
            }
          >
            Save edge review
          </Button>
          <p className="text-xs text-muted-foreground">
            Uses photo numbers and model IDs. Verify each flag before changing the model.
          </p>
        </SidebarSection>
      )}
      {wall && (
        <SidebarSection title="Photos at this point" className="space-y-2">
          <p role="status" className="text-xs">
            {coverage.error ||
              (!coverage.data
                ? 'Checking visibility…'
                : coverage.data.length
                  ? 'Visible from these estimated cameras.'
                  : 'No camera sees this point on the model.')}
          </p>
          <div className="flex flex-wrap gap-1">
            {coverage.data?.map((i) => (
              <Button key={i} size="xs" variant={i === index ? 'default' : 'outline'} onClick={() => select(i)}>
                View photo {i + 1}
              </Button>
            ))}
            <Button size="xs" variant="outline" onClick={() => setWall(undefined)}>
              Clear point
            </Button>
          </div>
        </SidebarSection>
      )}
      {overlap && shots[overlap.reference.i].checked === overlap.reference.pose && (
        <SidebarSection>
          <Neighbours
            request={overlap}
            cancel={() => setOverlap(undefined)}
            apply={(i, p) => {
              change(i)({ pose: p, source: 'overlap', request: undefined })
              select(i)
            }}
          />
        </SidebarSection>
      )}
      {active?.error && (
        <InlineAlert title="Photo matching" tone="warning">
          {active.error}
        </InlineAlert>
      )}
      {pose && !active.request && (
        <SidebarSection title="Alignment review" icon={ScanLine} className="space-y-2">
          <p className="text-xs" role="status">
            {analysisError ||
              (!result
                ? 'Checking model surfaces…'
                : !found
                  ? 'No visible model surface. Adjust the camera.'
                  : model.venue === 'main'
                    ? result.lines.filter((l) => l.kind !== 'roofline' && !l.unresolved && l.supported).length +
                      ' of ' +
                      result.lines.filter((l) => l.kind !== 'roofline' && !l.unresolved).length +
                      ' visible edge segments agree. Rooflines are approximate and excluded.'
                    : 'Check the building shape in Blend before projecting.')}
          </p>
          {result?.refinement && (
            <Button
              size="xs"
              variant="outline"
              onClick={() =>
                update({
                  source: 'edges',
                  pose: { ...pose, bearing: result.refinement!.bearing, pitch: result.refinement!.pitch },
                })
              }
            >
              Refine with edges
            </Button>
          )}
          <ToggleRow
            label="I checked the alignment"
            disabled={!found}
            active={checked}
            onClick={() => {
              setProject(undefined)
              update({
                checked: checked ? undefined : pose,
                review:
                  !checked && analysis && result && model.venue === 'main'
                    ? edgeReview(analysis.view, result)
                    : undefined,
              })
              if (overlap?.reference.i === index) setOverlap(undefined)
            }}
          />
          <div className="flex flex-wrap gap-1">
            <Button
              size="xs"
              disabled={!checked || !found}
              variant={texture ? 'default' : 'outline'}
              aria-pressed={!!texture}
              onClick={() => setProject(texture ? undefined : pose)}
            >
              {texture ? 'Hide projection' : 'Project onto walls'}
            </Button>
            {shots.length > 1 && (
              <Button
                size="xs"
                variant="outline"
                disabled={
                  !checked ||
                  !found ||
                  !!jobs.length ||
                  !!cameraFileToOpen ||
                  !!(overlap && shots[overlap.reference.i].checked === overlap.reference.pose)
                }
                onClick={matchOthers}
              >
                Match overlapping photos
              </Button>
            )}
          </div>
        </SidebarSection>
      )}
      {active && <Controls shot={active} model={model} change={update} manual={() => setManual(true)} />}
      <SidebarSection>
        <Button variant="outline" size="sm" asChild>
          <Link to="?">
            <ArrowLeft /> Back to campus
          </Link>
        </Button>
      </SidebarSection>
    </MapSidebarShell>
  )
  return (
    <MapSectionLayout
      desktopSidebarWidth={330}
      sidebar={sidebar}
      mobilePeekTitle="Campus photos"
      mobilePeekSubtitle={photo ? 'Adjust camera and check matches' : 'Choose one or more photos'}
      mobileInitialSheetState={shots.length ? 'collapsed' : 'half'}
    >
      {cameraFileToOpen && <LoadCameras file={cameraFileToOpen} apply={restore} />}
      {!cameraFileToOpen &&
        jobs.map(({ shot, i }) =>
          shot.request && shot.photo ? (
            <SearchShot key={i} request={shot.request} photo={shot.photo} model={model} change={change(i)} />
          ) : (
            <LoadShot key={i} saved={shot.saved} file={shot.file} model={model} ground={ground} change={change(i)} />
          ),
        )}
      <div
        className="absolute inset-0 flex flex-col overflow-hidden lg:flex-row"
        style={{ ...belowToolbar, bottom: 'min(65%, var(--map-mobile-sheet-visible-height, 0px))' }}
      >
        {photo && (
          <div className="min-h-0 min-w-0 flex-1 lg:flex-[2]">
            <Comparison
              result={result}
              key={index}
              photo={photo}
              pose={pose}
              model={model}
              adjust={(p) => update({ pose: p, request: undefined, source: 'adjusted' })}
            />
          </div>
        )}
        {active && !photo && (
          <p className="m-auto p-4 text-sm" role="status">
            {active.error ?? 'Preparing photo…'}
          </p>
        )}
        <div className="min-h-0 min-w-0 flex-1">
          <CampusPhotoPlan
            model={model}
            shots={shots}
            index={index}
            onSelect={select}
            place={place}
            texture={texture}
            wall={wall}
            onWall={setWall}
          />
        </div>
      </div>
      {windowRequest && <WindowComparisonDialog request={windowRequest} close={() => setWindows(false)} />}
      {manual && photo && (
        <CampusPhotoDialog
          name={active.file.name}
          photo={photo}
          model={model}
          ground={ground}
          initial={pose && spot(pose)}
          onClose={() => setManual(false)}
          onApply={(fit) => {
            update({ pose: fit.pose, source: 'points', request: undefined })
            setManual(false)
          }}
        />
      )}
    </MapSectionLayout>
  )
}

export default function CampusPhotoWorkspace() {
  const [venue, setVenue] = useState<Venue>('main')
  const terrain = useRead(groundAtom)
  const model = useMemo(() => photoModel(venue, terrain.data), [venue, terrain.data])
  const [shots, setShots] = useState<Shot[]>([])
  const [batch, setBatch] = useState(0)
  const [cameraFileToOpen, openCameras] = useState<File>()
  const [warning, warn] = useState('')
  function open(files: File[]) {
    const cameras = files.filter((f) => /\.json$/i.test(f.name))
    const photos = files.filter((f) => !cameras.includes(f))
    if (cameras.length > 1 || (!photos.length && !shots.length && cameras.length)) {
      warn('Choose the photos and one camera file together.')
      return
    }
    warn('')
    openCameras(cameras[0])
    if (!photos.length) return
    setShots(photos.map((file) => ({ file })))
    setBatch((v) => v + 1)
  }
  const chooser = (
    <>
      <SegmentedControl<Venue>
        label="Building model"
        size="sm"
        value={venue}
        onChange={(value) => {
          setVenue(value)
          open(shots.map((s) => s.file))
        }}
        options={[
          { value: 'main', label: '03–10 · Main' },
          { value: '11', label: '11 · EFL' },
          { value: '14', label: '14 · Sport' },
        ]}
      />
      <FileButton
        multiple
        variant="default"
        label="Open campus photos"
        accept="image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif,.json"
        onFiles={open}
      >
        <Camera />
        {shots.length ? 'Change photos' : 'Choose photos'}
      </FileButton>
      {!shots.length && (
        <p className="text-xs text-muted-foreground">Choose original photos. Include a saved camera file to resume.</p>
      )}
      {warning && (
        <p role="status" className="text-xs">
          {warning}
        </p>
      )}
      {terrain.error && <p className="text-xs">Ground unavailable. Starting at building level.</p>}
    </>
  )
  if (terrain.loading) return <p role="status">Preparing campus model…</p>
  return (
    <Workspace
      key={batch}
      cameraFileToOpen={cameraFileToOpen}
      openCameras={openCameras}
      model={model}
      ground={terrain.data}
      shots={shots}
      setShots={setShots}
      chooser={chooser}
    />
  )
}
