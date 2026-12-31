import { lazy, Suspense, useEffect, useEffectEvent, useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Camera, FolderOpen, ScanLine, SlidersHorizontal, Images, MapPinned, RotateCcw } from 'lucide-react'
import { MapSectionLayout, MAP_SIDEBAR_CLASS } from '@/components/layout/MapSectionLayout'
import type { CommandState } from '@/components/interfaces/workspaceKit'
import { AcceptedCamera } from '@/components/photo-matching/AcceptedCamera'
import { CameraFiles } from '@/components/photo-matching/CameraFiles'
import { PhotoRow, PixelPicture } from '@/components/photo-matching/PhotoRow'
import type { PhotoStripTone } from '@/components/photo-matching/photoTone'
import { SaveCheckSheet } from '@/components/photo-matching/SaveCheckSheet'
import { Button, buttonVariants } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { CopyButton } from '@/components/ui/copy-button'
import { FileDropTarget } from '@/components/ui/file-drop-target'
import { FileButton } from '@/components/ui/file-button'
import { MapSidebarShell, SidebarSection, InlineAlert } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TilePane } from '@/components/ui/tiled-workspace'
import { ToggleRow } from '@/components/ui/toggle-row'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { downloadText } from '@/lib/download'
import { cn } from '@/lib/utils'
import type { BuildingSearch, BuildingView } from '@/lib/photoMatching/buildingFit'
import { assignCameras } from '@/lib/photoMatching/cameraAssignment'
import { compareReviews, edgeReview } from '@/lib/photoMatching/edgeReview'
import { cameraFile, type MatchedCamera } from '@/lib/photoMatching/matchedCamera'
import { pairResiduals, worstCheckPoint } from '@/lib/photoMatching/pairResiduals'
import { NO_PAIRS } from '@/lib/photoMatching/pointPairs'
import { resizedCamera } from '@/lib/photoMatching/surfaceProjection'
import { useRead } from '@/lib/state/web/hooks'
import { cameraFromEye, campusViewInRange, metresUnderground, type Camera as Pose, type Spot } from './campusPhoto'
import { CampusPhotoCandidates } from './CampusPhotoCandidates'
import { CampusPhotoCompare, type ModelLook } from './CampusPhotoCompare'
import CampusPhotoDialog from './CampusPhotoDialog'
import { campusPhotoEdges } from './campusPhotoEdges'
import { CampusPhotoPlan } from './CampusPhotoPlan'
import { Neighbours } from './CampusPhotoReview'
import { perspectivePicture, photoModel, type Model } from './campusPhotoScene'
import type { CampusSession } from './campusPhotoStore'
import {
  isAccepted,
  search,
  spot,
  surveyEyes,
  unsettled,
  viewPose,
  type Change,
  type Photo,
  type Shot,
  type ShotSource,
} from './campusShot'
import type { GroundHeight } from './campusGround'
import type { OverlapRequest } from './campusOverlap'
import { venueNames, type Venue } from './mapFloors'
import type { MatchCommand } from './matching/tool'
import { belowToolbar } from './mobileToolbar'
import { AroundShot } from './photos/AroundShot'
import { readDeskList } from './photos/desk/deskList'
import { server } from './photos/photoServer'
import { libraryShots, sendToLibrary, type LibraryShots } from './photos/matchLibrary'
import {
  buildingSearchAtom,
  campusPhotoAtom,
  facadeAtom,
  facadeIdle,
  groundAtom,
  savedCamerasAtom,
  wallAtom,
  wallIdle,
} from './state/web'
import { useCampusSession } from './useCampusSession'
import { useRealisticModel } from './walk/ModelPicture'
import { useModelSettings } from './walk/useModelSettings'
import { WindowComparisonDialog } from './WindowComparisonDialog'

const MatchDesk = lazy(() => import('./matching/MatchDesk'))

function LoadShot({
  file,
  saved,
  byPhone,
  kept,
  model,
  ground,
  change,
}: {
  file: File
  saved?: MatchedCamera
  byPhone?: { error?: number }
  kept?: Pose
  model: Model
  ground?: GroundHeight
  change: Change
}) {
  const { data, error } = useRead(campusPhotoAtom(file))
  const done = useEffectEvent((photo: Photo) => {
    if (kept) {
      change({ photo, pose: kept })
      return
    }
    if (saved && byPhone) {
      const pose = cameraFromEye(photo, spot(saved), saved)
      const exif = { ...photo.exif, horizontalErrorMeters: byPhone.error }
      const request = search(model, { ...photo, exif }, spot(saved), false, pose)
      change({ photo, pose, source: 'GPS', request })
      return
    }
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
    // Views that tie are the person's to choose between: the camera stays where it was.
    const tie = unsettled(candidates)
    const first = request.survey || tie ? undefined : candidates[0]
    change({
      request: undefined,
      candidates,
      unsettled: tie,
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

/** The view of the search that the camera started from. */
const chosenOf = ({ candidates, selection }: Shot) => (selection === undefined ? undefined : candidates?.[selection])

function BuildingMatch({
  shot,
  model,
  change,
  searchHere,
  manual,
}: {
  shot: Shot
  model: Model
  change: Change
  searchHere: () => void
  manual: () => void
}) {
  const { pose, photo, candidates, source } = shot
  if (!photo) return null
  const chosen = chosenOf(shot)
  return (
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
      {!shot.request && <CampusPhotoCandidates shot={shot} photo={photo} model={model} change={change} />}
      {chosen && source === 'outline' && (
        <p className="text-xs" role="status">
          Suggested view. Verify the walls independently.
        </p>
      )}
      {source === 'overlap' && <p className="text-xs">Estimated from overlapping photos. Check the building edges.</p>}
      {source === 'edges' && <p className="text-xs">Refined against visible model edges. Check the result.</p>}
      {source === 'adjusted' && <p className="text-xs">Camera adjusted by hand.</p>}
      {source === 'saved' && <p className="text-xs">Saved camera. Check the landmarks before using this estimate.</p>}
      {source === 'points' && <p className="text-xs">Camera fitted to your landmarks.</p>}
      {candidates?.length === 0 && !shot.request && (source === 'GPS' || source === 'adjusted' || !pose) && (
        <p className="text-xs">No reliable outline found. Use landmarks or adjust the camera.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {pose && (
          <Button variant="outline" size="xs" disabled={!!shot.request} onClick={searchHere}>
            Search here
          </Button>
        )}
        <Button variant="outline" size="xs" onClick={manual}>
          Match landmarks
        </Button>
      </div>
    </SidebarSection>
  )
}

function CameraFields({ shot, model, change }: { shot: Shot; model: Model; change: Change }) {
  const { pose, photo } = shot
  if (!photo || !pose) return null
  const chosen = chosenOf(shot)
  const [x, h, z] = model.point(spot(pose))
  function adjust(p: Pose) {
    change({ pose: p, request: undefined, source: 'adjusted' })
  }
  function move(a: number, b: number, c: number) {
    adjust(cameraFromEye(photo!, model.at(a, b, c), pose!))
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
    <SidebarSection title="Camera" icon={SlidersHorizontal} className="space-y-2">
      {range('Heading', pose.bearing, 0, 360, (bearing) => adjust({ ...pose, bearing }))}
      {range('Pitch', pose.pitch, -85, 85, (pitch) => adjust({ ...pose, pitch }))}
      {range('Roll', pose.roll, -45, 45, (roll) => adjust({ ...pose, roll }))}
      {range('Horizontal field of view', pose.hfov, 10, 145, (hfov) =>
        adjust(cameraFromEye(photo, spot(pose), { ...pose, hfov })),
      )}
      {/* A tenth of a per cent of the picture's width. Only a cropped or straightened photo needs them. */}
      {range(
        'Lens right of middle',
        (pose.shiftX ?? 0) * 100,
        -50,
        50,
        (x) => adjust({ ...pose, shiftX: x / 100 }),
        '%',
      )}
      {range('Lens below middle', (pose.shiftY ?? 0) * 100, -50, 50, (y) => adjust({ ...pose, shiftY: y / 100 }), '%')}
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
  )
}

const HOW: Record<ShotSource, string> = {
  overlap: 'Estimated from overlapping photos',
  edges: 'Refined against the model’s edges',
  saved: 'From a saved camera',
  GPS: 'The photo’s GPS, not matched',
  adjusted: 'Set by hand',
  points: 'Solved from paired points',
  outline: 'Matched to the building’s outline',
}
/** The landmark fit, while the camera is still the one it gave. */
const fitOf = ({ fit, pose }: Shot) => (fit && fit.pose === pose ? fit : null)

function sheetFacts(shot: Shot, camera: Pose) {
  const fit = fitOf(shot)
  const accepted = isAccepted(shot)
  return {
    camera,
    how: shot.source ? HOW[shot.source] : 'Not recorded',
    acceptedAt: accepted ? shot.accepted!.at : null,
    solve: fit,
    checks: fit && worstCheckPoint(pairResiduals(shot.points?.pairs ?? [], shot.points?.off ?? [], fit)),
    doubts: [
      ...(shot.unsettled ? ['Another view fits the outline about as well.'] : []),
      ...(accepted ? [] : ['Nobody has checked this camera yet.']),
    ],
  }
}

/** What a photo needs, for its dot. */
function shotState(shot: Shot): { tone: PhotoStripTone; text: string } {
  if (shot.error) return { tone: 'failed', text: 'needs a look' }
  if (!shot.photo) return { tone: 'working', text: 'opening' }
  if (shot.request) return { tone: 'working', text: 'searching' }
  if (isAccepted(shot)) return { tone: 'done', text: 'checked' }
  if (shot.accepted) return { tone: 'help', text: 'moved since you checked it' }
  if (shot.unsettled && shot.source !== 'outline') return { tone: 'help', text: 'choose a view' }
  return shot.pose ? { tone: 'ready', text: 'check the camera' } : { tone: 'help', text: 'needs a starting point' }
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

/** On a phone there is room for one at a time. */
type Pane = 'photo' | 'plan'
const ALONE = 'max-lg:absolute max-lg:inset-0'

function Workspace({
  model,
  ground,
  shots,
  setShots,
  ids,
  onAdd,
  chooser,
  onSave,
  sent,
  unsaved,
  cameraFileToOpen,
  openCameras,
}: {
  cameraFileToOpen?: File
  openCameras: (file?: File) => void
  model: Model
  ground?: GroundHeight
  shots: Shot[]
  setShots: React.Dispatch<React.SetStateAction<Shot[]>>
  /** The photos' records on the photo map, in the order of `shots`. */
  ids?: readonly string[]
  /** Opens another photo of the photo map after the last. */
  onAdd: (id: string) => Promise<boolean>
  chooser: ReactNode
  /** Puts the cameras on the photo map. */
  onSave: () => void
  /** How that went. */
  sent?: { text: string; failed?: boolean; dismiss: () => void }
  /** A camera that was found here, and is not on the photo map yet. */
  unsaved: (shot: Shot, index: number) => boolean
}) {
  const [params, setParams] = useSearchParams()
  const wide = useMediaQuery('(min-width: 768px)')
  const [index, select] = useState(0)
  const [pane, setPane] = useState<Pane>('photo')
  const [wall, setWall] = useState<Spot>()
  const [project, setProject] = useState<Pose>()
  const [overlap, setOverlap] = useState<OverlapRequest>()
  const [windows, setWindows] = useState(false)
  const [manual, setManual] = useState(false)
  const [message, setMessage] = useState('')
  const [adding, setAdding] = useState(false)
  async function openAround(id: string) {
    const at = ids?.indexOf(id) ?? -1
    if (at >= 0) {
      select(at)
      return
    }
    setAdding(true)
    const last = shots.length
    if (await onAdd(id)) select(last)
    else setMessage('That photo did not open.')
    setAdding(false)
  }
  const estimates = shots.flatMap((s) => (s.pose ? [{ name: s.file.name, pose: s.pose }] : []))
  function restore(views: MatchedCamera[], error?: string) {
    openCameras(undefined)
    if (error) {
      setMessage(error)
      return
    }
    const { assigned: updates, left } = assignCameras(
      views,
      shots.map(({ file }) => file.name),
      {
        lone: (view) => (view.photoName === null && shots.length === 1 ? 0 : null),
        usable: (view) => campusViewInRange(model.point(spot(view)), model.base, view),
      },
    )
    if (updates.size) {
      setOverlap(undefined)
      setProject(undefined)
      setShots((current) =>
        current.map((s, i) => {
          const saved = updates.get(i)
          if (!saved) return s
          if (!s.photo) return { ...s, saved, kept: undefined }
          return {
            ...s,
            pose: cameraFromEye(s.photo, spot(saved), saved),
            source: 'saved',
            unsettled: false,
            request: undefined,
          }
        }),
      )
    }
    setMessage(left.length ? 'Some cameras did not match a unique photo name and the selected campus area.' : '')
  }
  const active = shots[index]
  const change = (i: number) => (patch: Partial<Shot>) =>
    setShots((current) =>
      current.map((s, j) =>
        i === j
          ? // A camera set another way settles it: the tied views no longer wait for a choice.
            { ...s, ...(patch.pose && patch.source !== 'outline' ? { unsettled: false } : {}), ...patch }
          : s,
      ),
    )
  const update = change(index)
  const jobs = shots
    .map((shot, i) => ({ shot, i }))
    .filter(({ shot }) => shot.request || (!shot.error && !shot.photo))
    .slice(0, 2)
  const pose = active?.pose
  const photo = active?.photo
  const [look, setLook] = useState<ModelLook>('realistic')
  // Built once for all the photos of the set.
  const modelView = useModelSettings()
  const realistic = useRealisticModel(active?.floor, false, look === 'realistic' && !!pose, modelView.plan)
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
  const checked = !!active && isAccepted(active)
  const buried = pose && metresUnderground(pose, ground)
  // Neighbours are matched from an accepted camera, and only while it is the one they were asked from.
  const matching =
    overlap && isAccepted(shots[overlap.reference.i]) && shots[overlap.reference.i].pose === overlap.reference.pose
  const evidence = useMemo(
    () => compareReviews(shots.map((s) => (isAccepted(s) ? s.accepted?.review : undefined))),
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
      return [
        {
          i,
          pixels: s.photo.pixels,
          pose: s.pose ?? cameraFromEye(s.photo, spot(pose), { ...pose, hfov, shiftX: 0, shiftY: 0 }),
        },
      ]
    })
    setOverlap({
      reference: { i: index, pixels: photo.pixels, pose },
      targets,
      origin: model.origin,
      eye: model.point(spot(pose)),
      depth: result.depth,
    })
  }
  function searchHere() {
    if (pose && photo) update({ request: search(model, photo, spot(pose), true, pose), error: undefined })
  }
  function refine() {
    if (!pose || !result?.refinement) return
    const { bearing, pitch } = result.refinement
    update({ source: 'edges', pose: { ...pose, bearing, pitch } })
  }
  function tick() {
    if (!active || !pose) return
    setProject(undefined)
    update({
      accepted: checked
        ? undefined
        : {
            pose,
            source: active.source,
            at: new Date().toISOString(),
            review: analysis && result && model.venue === 'main' ? edgeReview(analysis.view, result) : undefined,
          },
    })
    if (overlap?.reference.i === index) setOverlap(undefined)
  }
  const layOnWalls = () => setProject(texture ? undefined : pose)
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
  const choose = (
    <SidebarSection className="space-y-2">
      {chooser}
      <p className="text-xs text-muted-foreground">
        {server
          ? 'Photos stay in this browser until you save them to the photo map, which is on a server.'
          : 'Photos are kept in this browser and never uploaded.'}{' '}
        Saved cameras include locations.
      </p>
    </SidebarSection>
  )
  const strip = !!shots.length && (
    <SidebarSection title={'Photos · ' + shots.length} icon={Images}>
      <PhotoRow
        wrap
        activeId={String(index)}
        onOpen={(id) => select(Number(id))}
        photos={shots.map((shot, i) => {
          const { tone, text } = shotState(shot)
          return {
            id: String(i),
            label: `Photo ${i + 1}`,
            title: `${shot.file.name} · ${text}`,
            tone,
            badge: String(i + 1),
            picture: shot.photo && <PixelPicture pixels={shot.photo.pixels} />,
          }
        })}
      />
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
        <CameraFiles
          cameras={estimates}
          fileName="campus-cameras.json"
          disabled={!!cameraFileToOpen || !!jobs.length}
          onOpen={([file]) => openCameras(file)}
        />
      </div>
      {message && (
        <p className="mt-2 text-xs" role="status">
          {message}
        </p>
      )}
    </SidebarSection>
  )
  const around = ids?.[index] && (
    <AroundShot
      id={ids[index]}
      pose={active?.pose}
      open={ids}
      busy={adding}
      onOpen={(id) => void openAround(id)}
      onStand={({ photo: { camera } }) => {
        if (!photo || !camera) return
        const { bearing, pitch, roll } = camera
        // Its own lens stays: only where it was taken from, and which way, comes from the other photo.
        const hfov = pose?.hfov ?? photo.exif.fov?.horizontal ?? camera.hfov
        update({
          pose: cameraFromEye(photo, spot(camera), { bearing, pitch, roll, hfov }),
          source: 'adjusted',
          request: undefined,
          error: undefined,
        })
      }}
    />
  )
  const evidenceSection = evidence.frames.length > 0 && (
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
        onClick={() => downloadText(JSON.stringify(evidence, null, 2), 'campus-edge-review.json', 'application/json')}
      >
        Save edge review
      </Button>
      <p className="text-xs text-muted-foreground">
        Uses photo numbers and model IDs. Verify each flag before changing the model.
      </p>
    </SidebarSection>
  )
  const atWall = wall && (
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
  )
  const neighbours = matching && (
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
  )
  const trouble = active?.error && (
    <InlineAlert title="Photo matching" tone="warning">
      {active.error}
    </InlineAlert>
  )
  const alignment = pose && !active.request && (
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
        <Button size="xs" variant="outline" onClick={refine}>
          Refine with edges
        </Button>
      )}
      {buried && (
        <p role="status">
          This camera is {buried.toFixed(1)} m under the ground. Match landmarks and hold the eye height.
        </p>
      )}
      <ToggleRow label="I checked the alignment" disabled={!found} active={checked} onClick={tick} />
      {active.accepted && !checked && (
        <AcceptedCamera
          state="lapsed"
          title="The camera has moved since you checked it"
          onRestore={() => update({ pose: active.accepted!.pose, source: active.accepted!.source, request: undefined })}
        />
      )}
      <div className="flex flex-wrap gap-1">
        <Button
          size="xs"
          disabled={!checked || !found}
          variant={texture ? 'default' : 'outline'}
          aria-pressed={!!texture}
          onClick={layOnWalls}
        >
          {texture ? 'Hide projection' : 'Project onto walls'}
        </Button>
        {shots.length > 1 && (
          <Button
            size="xs"
            variant="outline"
            disabled={!checked || !found || !!jobs.length || !!cameraFileToOpen || !!matching}
            onClick={matchOthers}
          >
            Match overlapping photos
          </Button>
        )}
      </div>
      {photo && (
        <SaveCheckSheet
          name={active.file.name}
          facts={sheetFacts(active, pose)}
          pairs={active.points?.pairs ?? []}
          rows={pairResiduals(active.points?.pairs ?? [], active.points?.off ?? [], fitOf(active))}
          credits="Building: PGMaps model of the UNBC campus."
          pictures={async () => ({
            photo: await createImageBitmap(photo.blob),
            scene: perspectivePicture(model, pose, 1200),
          })}
        />
      )}
    </SidebarSection>
  )
  const building = active && (
    <BuildingMatch shot={active} model={model} change={update} searchHere={searchHere} manual={() => setManual(true)} />
  )
  const cameraFields = active && <CameraFields shot={active} model={model} change={update} />
  const jobsRunning = (
    <>
      {cameraFileToOpen && <LoadCameras file={cameraFileToOpen} apply={restore} />}
      {!cameraFileToOpen &&
        jobs.map(({ shot, i }) =>
          shot.request && shot.photo ? (
            <SearchShot key={i} request={shot.request} photo={shot.photo} model={model} change={change(i)} />
          ) : (
            <LoadShot
              key={i}
              saved={shot.saved}
              byPhone={shot.byPhone}
              kept={shot.kept}
              file={shot.file}
              model={model}
              ground={ground}
              change={change(i)}
            />
          ),
        )}
    </>
  )
  const dialogs = (
    <>
      {windowRequest && <WindowComparisonDialog request={windowRequest} close={() => setWindows(false)} />}
      {manual && photo && (
        <CampusPhotoDialog
          name={active.file.name}
          photo={photo}
          model={model}
          ground={ground}
          initial={(active.points?.pairs.length && active.eye) || (pose && spot(pose))}
          bearing={pose?.bearing}
          lens={pose}
          points={active.points ?? NO_PAIRS}
          onChange={(points, eye) => update({ points, eye })}
          onClose={() => setManual(false)}
          onApply={(fit) => {
            update({ pose: fit.pose, fit, source: 'points', request: undefined })
            setManual(false)
          }}
        />
      )}
    </>
  )
  const id = ids?.[index]
  const list = params.get('desk')
  /** Back where the photo was opened from: its list in the photo workplace, itself on the photo map, or the campus. */
  const home = !id
    ? { to: '?', label: 'Back to campus' }
    : list
      ? {
          to: `?view=photos&desk=${readDeskList(list)}&photo=${encodeURIComponent(id)}`,
          label: 'Back to the photo workplace',
        }
      : { to: `?view=photos&photo=${encodeURIComponent(id)}`, label: 'Back to the photo map' }
  const comparison = (frame?: (modes: ReactNode, body: ReactNode) => ReactNode) =>
    photo && (
      <CampusPhotoCompare
        result={result}
        frame={frame}
        key={index}
        photo={photo}
        pose={pose}
        model={model}
        look={look}
        onLook={setLook}
        realistic={realistic}
        view={modelView}
        floor={active.floor}
        onFloor={(floor) => update({ floor })}
        adjust={(p) => update({ pose: p, request: undefined, source: 'adjusted' })}
      />
    )
  const plan = (frame?: (buttons: ReactNode, body: ReactNode) => ReactNode) => (
    <CampusPhotoPlan
      model={model}
      frame={frame}
      shots={shots}
      index={index}
      onSelect={select}
      place={place}
      texture={texture}
      wall={wall}
      onWall={setWall}
    />
  )
  if (wide) {
    const opening = shots.some((shot) => !shot.photo && !shot.error)
    const waits = active && unsaved(active, index)
    const noCamera = { disabled: !pose || !!active?.request, reason: 'It needs a starting point on the model first.' }
    const notChecked = { disabled: !checked || !found, reason: 'Check the alignment first.' }
    const states: Record<MatchCommand, CommandState> = {
      previous: { disabled: index < 1, reason: 'This is the first photo.' },
      next: { disabled: index >= shots.length - 1, reason: 'There is no photo after this one.' },
      search: noCamera,
      landmarks: { disabled: !photo, reason: 'No photo is open.' },
      refine: { disabled: !pose || !!active?.request || !result?.refinement, reason: 'The edges give no better view.' },
      checked: {
        pressed: checked,
        disabled: !pose || !!active?.request || !found,
        reason: 'There is no camera with the model in view yet.',
      },
      project: { ...notChecked, pressed: !!texture },
      others: {
        ...(shots.length < 2 ? { disabled: true, reason: 'Only one photo is open.' } : notChecked),
        ...((jobs.length || cameraFileToOpen || matching) && { disabled: true, reason: 'A search is still going.' }),
      },
      windows: {
        disabled: model.venue !== 'main' || estimates.length < 2 || !!jobs.length || !!cameraFileToOpen,
        reason: 'It needs two photos of the main building with a camera.',
      },
      save: { disabled: !shots.length || opening, reason: opening ? 'A photo is still opening.' : 'No photo is open.' },
      beside: {
        disabled: !id || !pose || !!waits,
        reason: waits ? 'Save it to the photo map first.' : 'It needs a camera on the photo map first.',
      },
      desk: { disabled: !!waits, reason: 'Save it to the photo map first.' },
    }
    const run = (command: MatchCommand) => {
      if (command === 'previous') select(index - 1)
      else if (command === 'next') select(index + 1)
      else if (command === 'search') searchHere()
      else if (command === 'landmarks') setManual(true)
      else if (command === 'refine') refine()
      else if (command === 'checked') tick()
      else if (command === 'project') layOnWalls()
      else if (command === 'others') matchOthers()
      else if (command === 'windows') setWindows(true)
      else if (command === 'save') onSave()
      else if (command === 'beside' && id)
        setParams({ view: 'photos', desk: list ? readDeskList(list) : 'have', photo: id, beside: 'pane' })
      else if (command === 'desk')
        setParams({ view: 'photos', desk: list ? readDeskList(list) : 'all', ...(id && { photo: id }) })
    }
    const nothing = (
      <p className="p-3 text-sm" role="status">
        {active ? (active.error ?? 'Preparing photo…') : 'Choose one or more photos under Photos, or drop them here.'}
      </p>
    )
    return (
      <>
        {jobsRunning}
        {dialogs}
        <Suspense
          fallback={
            <p role="status" className="p-6">
              Opening the matching workplace…
            </p>
          }
        >
          <MatchDesk
            back={
              <Button variant="ghost" size="icon-xs" touchSize="default" asChild>
                <Link to={home.to} aria-label={home.label}>
                  <ArrowLeft />
                </Link>
              </Button>
            }
            place={venueNames[model.venue]}
            status={
              active ? [shotState(active).text, waits && 'not saved yet'].filter(Boolean).join(', ') : 'No photo open'
            }
            notice={
              sent
                ? { text: sent.text, error: sent.failed, dismiss: sent.dismiss }
                : active?.error
                  ? { text: active.error, error: true }
                  : undefined
            }
            photos={shots.map((shot) => ({ name: shot.file.name, state: shotState(shot).text }))}
            index={index}
            onSelect={select}
            states={states}
            onCommand={run}
            steps={{
              photos: (
                <>
                  {choose}
                  {strip}
                  {around}
                  {evidenceSection}
                </>
              ),
              match: active ? (
                <>
                  {trouble}
                  {building}
                  {alignment}
                  {atWall}
                  {neighbours}
                </>
              ) : (
                nothing
              ),
              camera: pose ? (
                cameraFields
              ) : (
                <p className="p-3 text-sm">It needs a starting point on the model first.</p>
              ),
            }}
            views={{
              photo: photo ? (
                comparison((modes, body) => (
                  <TilePane
                    title={active.file.name}
                    aside={shots.length > 1 && `${index + 1} of ${shots.length}`}
                    actions={modes}
                  >
                    {() => <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{body}</div>}
                  </TilePane>
                ))
              ) : (
                <TilePane title="Photo and model">{() => nothing}</TilePane>
              ),
              plan: plan((buttons, body) => (
                <TilePane title="Campus model" actions={buttons}>
                  {() => <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{body}</div>}
                </TilePane>
              )),
            }}
          />
        </Suspense>
      </>
    )
  }
  const sidebar = (
    <MapSidebarShell
      title="Campus photos"
      icon={Camera}
      className={MAP_SIDEBAR_CLASS}
      subtitle="UNBC · Camera matching"
      back={
        <Button variant="ghost" size="icon-xs" asChild>
          <Link to={home.to} aria-label={home.label}>
            <ArrowLeft />
          </Link>
        </Button>
      }
    >
      {choose}
      {strip}
      {around}
      {evidenceSection}
      {atWall}
      {neighbours}
      {trouble}
      {alignment}
      {building}
      {cameraFields}
      <SidebarSection>
        <Button variant="outline" size="sm" asChild>
          <Link to={home.to}>
            <ArrowLeft /> {home.label}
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
      {jobsRunning}
      <div
        className="absolute inset-0 flex flex-col overflow-hidden lg:flex-row"
        style={{ ...belowToolbar, bottom: 'min(65%, var(--map-mobile-sheet-visible-height, 0px))' }}
      >
        {photo && (
          // Both keep their size while one is out of sight, so neither starts again when it is back.
          <div className="shrink-0 px-2 py-1 lg:hidden">
            <SegmentedControl<Pane>
              label="Show the photo or the campus"
              value={pane}
              onChange={setPane}
              options={[
                { value: 'photo', label: 'Photo and model' },
                { value: 'plan', label: 'Campus from above' },
              ]}
            />
          </div>
        )}
        <div className="relative flex min-h-0 flex-1 flex-col lg:contents">
          {photo && (
            <div className={cn('min-h-0 min-w-0 lg:flex-[2]', ALONE, pane !== 'photo' && 'max-lg:invisible')}>
              {comparison()}
            </div>
          )}
          {active && !photo && (
            <p className="m-auto p-4 text-sm" role="status">
              {active.error ?? 'Preparing photo…'}
            </p>
          )}
          <div className={cn('min-h-0 min-w-0 flex-1', photo && ALONE, photo && pane !== 'plan' && 'max-lg:invisible')}>
            {plan()}
          </div>
        </div>
      </div>
      {dialogs}
    </MapSectionLayout>
  )
}

/** Photos opened from the photo map (`&photos=`): they go back there, and the set kept from last time stays. */
export default function CampusPhotoWorkspace() {
  const [params] = useSearchParams()
  const ids = params.get('photos') ?? ''
  const [opened, setOpened] = useState<LibraryShots | 'none'>()
  useEffect(() => {
    if (!ids) return
    let live = true
    libraryShots(ids.split(',')).then(
      (found) => live && setOpened(found ?? 'none'),
      () => live && setOpened('none'),
    )
    return () => {
      live = false
    }
  }, [ids])
  if (ids && !opened)
    return (
      <p role="status" className="p-4">
        Opening the photo…
      </p>
    )
  return <PhotoSet key={ids} from={opened === 'none' ? undefined : opened} missing={opened === 'none'} />
}

function PhotoSet({ from, missing }: { from?: LibraryShots; missing: boolean }) {
  const [venue, setVenue] = useState<Venue>(from?.venue ?? 'main')
  const terrain = useRead(groundAtom)
  const model = useMemo(() => photoModel(venue, terrain.data), [venue, terrain.data])
  const [shots, setShots] = useState<Shot[]>(from?.shots ?? [])
  const [batch, setBatch] = useState('')
  const session = useCampusSession(venue, batch, shots)
  const [ids, setIds] = useState(from?.ids)
  const [sent, setSent] = useState<{ text: string; failed?: boolean }>()
  /** The cameras as they were last put on the photo map. */
  const [onMap, setOnMap] = useState<readonly Shot[]>([])
  const [cameraFileToOpen, openCameras] = useState<File>()
  const [warning, warn] = useState(
    missing ? `That photo is not ${server ? 'on this server' : 'in this browser'}. Add it to the photo map first.` : '',
  )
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
    setIds(undefined)
    setShots(photos.map((file) => ({ file })))
    setBatch(crypto.randomUUID())
  }
  async function resume(kept: CampusSession) {
    const files = await session.resume(kept)
    if (!files) return
    openCameras(undefined)
    setVenue(kept.venue)
    setShots(kept.shots.map(({ name: _, pose, ...rest }, i) => ({ ...rest, file: files[i], kept: pose })))
    setBatch(kept.batch)
  }
  function remove() {
    setShots([])
    setBatch('')
    void session.remove()
  }
  async function add(id: string) {
    const found = await libraryShots([id]).catch(() => null)
    if (!found) return false
    setShots((now) => [...now, ...found.shots])
    setIds((now) => now && [...now, ...found.ids])
    return true
  }
  async function send() {
    setSent(undefined)
    try {
      const { photos, added } = await sendToLibrary(venue, shots, ids)
      if (!ids) setIds(photos)
      setOnMap(shots)
      const what = photos.length === 1 ? 'The photo is' : `${photos.length} photos are`
      setSent({ text: `${what} ${added ? 'on' : 'saved to'} the photo map.` })
    } catch {
      setSent({
        text: `The photo map could not be saved ${server ? 'on the server' : 'in this browser'}.`,
        failed: true,
      })
    }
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
      {!shots.length && session.offer && (
        <Button size="sm" touchSize="default" variant="outline" onClick={() => void resume(session.offer!)}>
          <FolderOpen />
          Continue with{' '}
          {session.offer.shots.length === 1 ? 'the last photo' : `the last ${session.offer.shots.length} photos`}
        </Button>
      )}
      {!!shots.length && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            touchSize="default"
            variant="outline"
            disabled={shots.some((shot) => !shot.photo && !shot.error)}
            onClick={() => void send()}
          >
            <MapPinned /> Save to photo map
          </Button>
          <Link to="?view=photos" className={buttonVariants({ variant: 'link', size: 'sm' })}>
            Open photo map
          </Link>
          {sent && (
            <p role="status" className="basis-full text-xs">
              {sent.text}
            </p>
          )}
        </div>
      )}
      {!ids && (!!shots.length || session.offer) && (
        <ConfirmRemoveButton
          label="Remove the photos from this browser"
          question="Remove these photos?"
          detail="Their cameras and paired points go with them. Save the cameras first to keep them."
          onConfirm={remove}
        >
          Remove photos
        </ConfirmRemoveButton>
      )}
      {session.problem && (
        <p role="status" className="text-xs">
          {session.problem}
        </p>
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
    <FileDropTarget
      className="h-full"
      label={shots.length ? 'Drop photos to open them instead of these' : 'Drop campus photos'}
      onFiles={open}
    >
      <Workspace
        key={batch}
        cameraFileToOpen={cameraFileToOpen}
        openCameras={openCameras}
        model={model}
        ground={terrain.data}
        shots={shots}
        setShots={setShots}
        ids={ids}
        onAdd={add}
        chooser={chooser}
        onSave={() => void send()}
        sent={sent && { ...sent, dismiss: () => setSent(undefined) }}
        unsaved={(shot, i) => {
          if (!shot.pose || shot.source === 'GPS') return false
          const { pose, accepted } = onMap[i] ?? {}
          if (pose === shot.pose) return accepted !== shot.accepted
          return shot.source !== 'saved' || !!shot.accepted
        }}
      />
    </FileDropTarget>
  )
}
