import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { useAtomValue } from '@effect/atom-react'
import {
  ArrowUpRight,
  Camera,
  Navigation2,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  ImagePlus,
  MapPin,
  Pencil,
  Plus,
  ScanLine,
  Video,
} from 'lucide-react'
import { PairMarks } from '@/components/photo-matching/PointPairs'
import { Button, buttonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { MAX_POINT_PAIRS } from '@/lib/photoMatching/pointPairs'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { DialogShell } from '@/components/ui/dialog-shell'
import { FORM_ROW_INPUT_CLASS, StyledSelect } from '@/components/ui/form-field'
import { ZoomPan } from '@/components/ui/zoom-pan'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { videoFrameAtom, keptCamerasAtom } from './state/frames'
import type { Elevations } from './state/trip'
import { clockText, replayAt } from './core/route'
import { closestTime, frameTimes, matchTypes, references, type XY } from './core/observations'
import { segmentMetres } from '@/lib/routeTools/geometry'
import { actualHFov, frameTime, type FrameCamera } from './matching/camera'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { byDistance, spotId, spotsFor } from './matching/spots'
import { SpotStrip } from './matching/SpotStrip'
import { FrameClock } from './matching/FrameClock'
import { FrameStrip } from './matching/FrameStrip'
import { FrameFiles, MarkEditor, type Draft } from './matching/MarkEditor'
import { Picture } from './matching/Picture'
import { PhotoMap } from './matching/PhotoMap'
import { framePath, linksAt, pixelOf, type FrameLink } from './matching/links'
import './matching/atlas.css'

type Props = {
  grid: Elevations | null
  time: number
  src: string
  scale: number
  sampleTimes?: number[]
  estimates?: readonly FrameCamera[]
  links: readonly FrameLink[]
  save: (items: readonly FrameLink[]) => void
  onView: (time: number, key: string) => void
  initialKey: string
  onMatch: (time: number) => void
  onSeek: (time: number) => void
  openFile: () => void
  onClose: () => void
}
const itemLabel = (t: number) =>
  clockText(t) + (Number.isInteger(t) ? '' : '.' + String(Math.round(t * 1000) % 1000).padStart(3, '0'))
const byTime = (a: number, b: number) => a - b

export default function FrameLibrary({
  time: opening,
  src,
  grid,
  scale,
  sampleTimes,
  estimates,
  links,
  save,
  onView,
  initialKey,
  onMatch,
  onSeek,
  openFile,
  onClose,
}: Props) {
  const linked = !!src && !sampleTimes
  const saved = useAtomValue(keptCamerasAtom)
  const [time, view] = useState(() => frameTime(opening, !!sampleTimes, sampleTimes))
  const [choice, setChoice] = useState(initialKey)
  const [mode, browse] = useState<'time' | 'place' | 'clue'>('time')
  const [camerasOnly, filterCameras] = useState(false)
  const cameraTimes = useMemo(() => estimates?.map(({ time }) => time) ?? [], [estimates])
  const estimated = cameraTimes.includes(time)
  const viewingCameras = camerasOnly && estimated && mode === 'time'
  const pose = saved.find((p) => p.src === src && p.time === time)?.pose
  const [search, near] = useState<XY | null>(null)
  const spots = useMemo(() => spotsFor(links, sampleTimes), [links, sampleTimes])
  const clues = useMemo(() => spots.filter((s) => s.graphicOnly), [spots])
  const [focus, magnify] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const reveal = () => {
    root.current?.scrollIntoView({ block: 'start' })
  }
  useEffect(() => onView(time, choice), [choice, onView, time])
  const [draft, edit] = useState<Draft | null>(null)
  const [frame, read] = useOwnedRun(videoFrameAtom)
  const request = useMemo(() => ({ src, time: time * scale, width: 1280 }), [src, time, scale])
  useEffect(() => {
    if (src) read(request)
  }, [src, request, read])
  const loaded = settledSuccess(frame)
  const pixels = loaded?.request === request ? loaded.pixels : null
  const error = failureText(frame, 'Could not read the picture.')
  const loc = replayAt(time)
  const annotations = linksAt(links, time)
  const times = useMemo(() => {
    if (viewingCameras) return cameraTimes
    const times = sampleTimes ?? frameTimes
    const extras = !sampleTimes
      ? [opening, time, ...links.map((l) => l.time), ...saved.filter((c) => c.src === src).map((c) => c.time)]
      : []
    return [...new Set([...times, ...extras.map((t) => frameTime(t))])].sort(byTime)
  }, [opening, src, time, links, saved, sampleTimes, viewingCameras, cameraTimes])
  const options = useMemo(
    () =>
      times.map((t) => {
        const found = references.filter((s) => s.time === t)
        const personal = linksAt(links, t)
        const titles = [...found.map((s) => s.title), ...personal.map((s) => s.title)]
        const stop = replayAt(t).stop
        const label =
          itemLabel(t) +
          ' · ' +
          (titles.join(' / ') || stop.name) +
          (cameraTimes.includes(t) ? ' · Camera estimate' : '')
        const searchText = [
          label,
          stop.name,
          stop.kind,
          ...found.flatMap((r) => [r.stop.name, r.stop.kind, r.map.label, r.place, r.group, matchTypes[r.kind]]),
          ...personal.map((p) => p.use),
        ].join(' ')
        return { value: String(t), label, searchText }
      }),
    [links, times, cameraTimes],
  )
  const selected = times.indexOf(time)
  const show = useCallback(
    (t: number, key = '') => {
      root.current?.scrollIntoView({ block: 'start' })
      magnify(0)
      const next = frameTime(t, !!sampleTimes, sampleTimes)
      view(next)
      setChoice(next === t ? key : '')
      edit(null)
    },
    [sampleTimes],
  )
  const go = useCallback(
    (t: number, key = '') => {
      browse('time')
      if (!cameraTimes.includes(t)) filterCameras(false)
      near(null)
      show(t, key)
    },
    [show, cameraTimes],
  )
  const built = references.filter((ref) => ref.time === time)
  const ref = built.find((ref) => ref.key === choice) ?? built[0]
  const own = annotations.find((item) => item.id === choice) ?? (ref ? undefined : annotations[0])
  const marks = [
    ...built.map((r) => ({ id: r.key, point: r.point, title: r.title, x: r.x, y: r.y, on: true })),
    ...annotations.map((r) => ({ ...r, on: r.use !== 'check' })),
  ].map((mark, i) => ({ ...mark, n: i + 1, pixel: pixelOf(mark, 100, 100) }))
  const shown = own?.id ?? ref?.key ?? ''
  const select = (id: string) => {
    setChoice(id)
    near(null)
    if (mode === 'clue' && !clues.some((s) => s.hits.some((h) => h.key === id))) browse('place')
    magnify((value) => (id === shown && !value ? 1 : 0))
  }
  const point: XY = own?.point ?? ref?.point ?? [loc.lng, loc.lat]
  const id = spotId(point)
  const selectedPin = spots.find((s) => s.id === id)
  const filter = mode === 'clue' && !clues.length ? 'place' : mode
  const visible = filter === 'clue' ? clues : spots
  const findHere = useCallback(
    (clicked: XY, exact?: string) => {
      const spot = exact ? visible.find((s) => s.id === exact) : byDistance(visible, clicked)[0]?.spot
      if (!spot) return
      const hit = spot.hits.reduce((a, b) => (Math.abs(b.time - time) < Math.abs(a.time - time) ? b : a))
      near(clicked)
      browse(filter === 'clue' ? 'clue' : 'place')
      show(hit.time, hit.key)
    },
    [visible, show, time, filter],
  )
  const metres = segmentMetres(point, [loc.lng, loc.lat])
  const gap =
    metres >= 1000
      ? (metres / 1000).toFixed(metres >= 10000 ? 0 : 1) + ' km'
      : Math.max(1, Math.round(metres / 10)) * 10 + ' m'
  const group = ref?.group
  const related = own
    ? links.filter((l) => l.title === own.title && l.time !== time)
    : references.filter((s) => s.time !== time && (group ? s.group === group : s.id === ref?.id))
  const available = sampleTimes ? new Set(sampleTimes) : null
  const otherFrames = related.filter((s) => !available || available.has(s.time))
  const put = useCallback((point: XY) => edit((prev) => prev && { ...prev, point, projected: false }), [])
  const nearestTime = !marks.length
    ? closestTime(
        time,
        spots.flatMap((s) => s.hits.map((h) => h.time)),
      )
    : null
  const nearest = spots.flatMap((s) => s.hits).find((h) => h.time === nearestTime)
  const here = own?.title ?? ref?.title ?? loc.stop.name
  const movePixel = (pixel: XY) => {
    if (!draft) return
    // A projected ground point is tied to its original sightline.
    edit(draft.projected && pose ? { ...draft, pixel, point: null, projected: false } : { ...draft, pixel })
  }
  const pick = (e: MouseEvent<HTMLElement>) => {
    if (!draft) return
    const box = e.currentTarget.getBoundingClientRect()
    const pixel: XY =
      e.detail === 0
        ? [50, 50]
        : [(100 * (e.clientX - box.left)) / box.width, (100 * (e.clientY - box.top)) / box.height]
    movePixel(pixel)
  }
  const start = (existing?: FrameLink) => {
    magnify(0)
    reveal()
    if (existing) edit({ ...existing, pixel: [existing.x, existing.y] })
    else
      edit({
        id: 'mark-' + (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)),
        time,
        point: null,
        title: '',
        note: '',
        use: 'area',
        pixel: null,
      })
  }
  const step = (t: number) => {
    if (!draft && Number.isFinite(t)) go(t)
  }
  const num = marks.find((m) => m.id === draft?.id)?.n ?? marks.length + 1
  const full = annotations.filter((m) => m.use !== 'area' && m.id !== draft?.id).length >= MAX_POINT_PAIRS
  const fitTime = framePath(time, own ? undefined : ref?.key)
  const share =
    location.protocol === 'file:' || import.meta.env.VITE_MICHAEL_PORTABLE === 'true'
      ? fitTime
      : new URL(fitTime, location.href).href
  const title = own ? 'Your mark' : (ref?.place ?? 'Replay estimate')
  const keep = (link: FrameLink) => {
    const exists = annotations.some((item) => item.id === link.id)
    save(exists ? links.map((item) => (item.id === link.id ? link : item)) : [...links, link])
    select(link.id)
    edit(null)
  }
  return (
    <DialogShell
      title="Frame map"
      theme="dark"
      size="xl"
      eyebrow="Michael Simulator"
      className="mf-shell"
      bodyClassName="mf-body"
      onClose={onClose}
    >
      <div className="mf-root" ref={root}>
        <div className="mf-top">
          <div className="mf-select">
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="Previous matched frame"
              onClick={() => step(times[selected - 1])}
              disabled={!!draft || selected <= 0}
            >
              <ChevronLeft />
            </Button>
            <StyledSelect
              className={FORM_ROW_INPUT_CLASS + ' min-w-0 flex-1'}
              value={String(time)}
              onValueChange={(v) => step(Number(v))}
              disabled={!!draft}
              options={options}
              searchable
              aria-label="Choose a frame"
              searchPlaceholder="Find a landmark, repair or camp"
            />
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="Next matched frame"
              disabled={!!draft || selected >= times.length - 1}
              onClick={() => step(times[selected + 1])}
            >
              <ChevronRight />
            </Button>
          </div>
          <div className="mf-views">
            {!draft && <FrameClock key={time} shown={itemLabel(time)} go={go} />}
            <Button size="sm" variant="outline" disabled={!!draft} onClick={() => onSeek(time)}>
              <Clapperboard />
              Show in replay
            </Button>
            <Button size="sm" disabled={!!draft || !pixels || !grid} onClick={() => onMatch(time)}>
              <ScanLine />
              Match terrain
            </Button>
          </div>
        </div>
        <div className="mf-pair">
          <section
            className="mf-image"
            aria-label="Reference frame"
            style={pixels ? { aspectRatio: pixels.width + '/' + pixels.height } : undefined}
          >
            {pixels ? (
              <ZoomPan label="frame" className="h-full w-full" wheel="modified" resetKey={time} doubleClick={!draft}>
                <div className="mf-pixels relative h-full w-full">
                  <Picture pixels={pixels} />
                  {draft && (
                    <button
                      type="button"
                      className="absolute inset-0 cursor-crosshair"
                      aria-label="Mark a spot on the frame"
                      onClick={pick}
                    />
                  )}
                  <PairMarks
                    size={{ width: 100, height: 100 }}
                    marks={marks.filter((m) => m.id !== draft?.id)}
                    onSelect={draft ? undefined : select}
                    selectedId={shown}
                  />
                  {draft?.pixel && (
                    <PairMarks
                      size={pixels}
                      marks={[
                        {
                          id: draft.id,
                          pixel: [(draft.pixel[0] * pixels.width) / 100, (draft.pixel[1] * pixels.height) / 100],
                          n: num,
                          on: draft.use !== 'check',
                        },
                      ]}
                      onMove={(_, pixel) =>
                        movePixel([(pixel[0] * 100) / pixels.width, (pixel[1] * 100) / pixels.height])
                      }
                    />
                  )}
                </div>
              </ZoomPan>
            ) : !src ? (
              <div className="mf-empty">
                <ImagePlus />
                <b>View the source frame</b>
                <p>Link the 41-minute film or open the matched stills ZIP below. Files stay on this device.</p>
                <Button size="sm" variant="outline" onClick={openFile}>
                  <Video />
                  Choose video
                </Button>
              </div>
            ) : (
              <div className="mf-empty" role="status">
                {error || 'Opening frame…'}
              </div>
            )}
            <span className="mf-badge">{itemLabel(time)}</span>
          </section>
          <PhotoMap
            grid={grid}
            focus={focus}
            focusZoom={
              own ? 13 : ref?.kind === 'site' ? 12.8 : ref?.kind === 'graphic' ? 9.4 : ref?.kind === 'town' ? 11.9 : 11
            }
            origin={point}
            marks={marks}
            time={time}
            pose={pose}
            selected={shown}
            pending={draft?.point ?? null}
            placing={!!draft}
            put={put}
            spots={visible}
            finding={filter !== 'time'}
            find={findHere}
            select={select}
          />
        </div>
        <div className="mf-info">
          <span>
            {viewingCameras ? 'Camera estimates' : linked ? 'Linked video' : src ? 'Matched stills' : 'Reference list'}{' '}
            · {selected + 1} / {times.length}
          </span>
          {pose ? (
            <span className="mf-camera-note">
              <Camera size={13} />
              Kept · {Math.round(pose.bearing)}° · {Math.round(actualHFov(pose))}° across
            </span>
          ) : estimated ? (
            <span className="mf-camera-note" title="Choose Match terrain to try the estimate">
              <Camera size={13} />
              Camera estimate
            </span>
          ) : null}
          <span
            className="mf-replay"
            title="Estimated position on the replay. This is separate from a camera estimate."
          >
            <Navigation2 size={13} />
            {!marks.length ? 'Replay position' : metres < 10 ? 'Replay at marker' : 'Replay ~' + gap + ' away'}
          </span>
          <span>
            <MapPin size={13} />
            {title} · {point[1].toFixed(3)}° N {Math.abs(point[0]).toFixed(3)}° W
          </span>
        </div>
        {!draft && (
          <div className="mf-browser">
            <div className="mf-browser-controls">
              <SegmentedControl
                label="Browse frames"
                size="sm"
                fullWidth={false}
                value={filter}
                options={[
                  { value: 'time', label: 'Timeline' },
                  { value: 'place', label: 'By place', disabled: !spots.length },
                  {
                    value: 'clue',
                    label: 'Map or caption · ' + clues.length,
                    disabled: !clues.length,
                    title: 'Pins supported only by a graphic',
                  },
                ]}
                onChange={(value) => {
                  filterCameras(false)
                  browse(value)
                  near(null)
                  if (value === 'time') return
                  const places = value === 'clue' ? clues : spots
                  const from = byDistance(places, point)[0]?.spot
                  if (from && !from.hits.some((s) => s.key === shown)) {
                    const hit = from.hits[0]
                    show(hit.time, hit.key)
                  }
                }}
              />
              {!!cameraTimes.length && (
                <Button
                  variant={viewingCameras ? 'secondary' : 'outline'}
                  size="xs"
                  touchSize="sm"
                  aria-pressed={viewingCameras}
                  title="Show only shots with a camera estimate. Use Match terrain to try one."
                  onClick={() => {
                    filterCameras(!viewingCameras)
                    browse('time')
                    near(null)
                    if (!estimated)
                      show(cameraTimes.reduce((a, b) => (Math.abs(a - time) <= Math.abs(b - time) ? a : b)))
                  }}
                >
                  <Camera /> Cameras · {cameraTimes.length}
                </Button>
              )}
              {filter === 'time' && selectedPin && selectedPin.hits.length > 1 && (
                <Button
                  size="xs"
                  touchSize="sm"
                  variant="ghost"
                  onClick={() => {
                    near(null)
                    filterCameras(false)
                    browse('place')
                  }}
                >
                  <MapPin />
                  At this pin · {selectedPin.hits.length}
                </Button>
              )}
            </div>
            {filter === 'time' ? (
              <FrameStrip times={times} time={time} go={go} src={src} scale={scale} links={links} />
            ) : (
              <SpotStrip
                spots={visible}
                active={id}
                selected={shown}
                origin={point}
                search={search}
                clues={filter === 'clue'}
                src={src}
                scale={scale}
                go={show}
              />
            )}
          </div>
        )}
        {draft ? (
          <MarkEditor
            pose={pose}
            grid={grid}
            value={draft}
            set={edit}
            links={links}
            full={full}
            close={() => edit(null)}
            onSave={keep}
          />
        ) : (
          <div className="mf-review">
            <section>
              <div className="mf-kicker">
                {own
                  ? own.projected
                    ? 'Ground estimate from camera'
                    : own.use === 'control'
                      ? 'Fit point'
                      : own.use === 'check'
                        ? 'Check point'
                        : 'Personal mark'
                  : ref
                    ? matchTypes[ref.kind]
                    : 'Between references'}
              </div>
              <h3>{here}</h3>
              <p>
                {own
                  ? own.note || 'A feature marked in this tab.'
                  : (ref?.note ??
                    'No recorded feature in this shot. The map shows the estimated route position. Choose a landmark or add your own mark.')}
              </p>
              <div className="mf-links">
                {nearest && (
                  <Button
                    size="xs"
                    touchSize="sm"
                    variant="outline"
                    title={nearest.title}
                    onClick={() => go(nearest.time, nearest.key)}
                  >
                    Nearest match · {itemLabel(nearest.time)}
                  </Button>
                )}
                {!own && ref && (
                  <a href={ref.map.url} target="_blank" rel="noreferrer">
                    Map reference · {ref.map.label} <ArrowUpRight size={13} className="inline-block" />
                  </a>
                )}
                <CopyButton
                  text={share}
                  title="Copy the simulator link to this time. Personal marks stay in your file."
                  className={buttonVariants({ size: 'xs', variant: 'ghost' })}
                >
                  Copy frame link
                </CopyButton>
              </div>
              {otherFrames.length > 0 && (
                <div className="mf-related">
                  <span>{!own && group ? group : 'Also seen'}</span>
                  {otherFrames
                    .filter((r, i) => related.findIndex((a) => a.time === r.time) === i)
                    .map((r) => (
                      <Button
                        size="xs"
                        touchSize="sm"
                        key={r.id + '-' + r.time}
                        variant="outline"
                        onClick={() => go(r.time, 'key' in r ? r.key : r.id)}
                        title={r.title}
                      >
                        {itemLabel(r.time)}
                      </Button>
                    ))}
                </div>
              )}
            </section>
            <section className="mf-list">
              <div className="mf-title">
                <b>Seen here · {marks.length}</b>
                <Button
                  size="xs"
                  touchSize="sm"
                  variant="outline"
                  disabled={!pixels || links.length >= 2000}
                  onClick={() => start()}
                >
                  <Plus />
                  Add mark
                </Button>
              </div>
              {marks.map((m) => (
                <div key={m.id} className="mf-mark">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="min-w-0 flex-1 justify-start"
                    aria-pressed={m.id === shown}
                    onClick={() => select(m.id)}
                  >
                    <b>{m.n}</b>
                    <span className="truncate">{m.title}</span>
                  </Button>
                  {own?.id === m.id && (
                    <>
                      <Button size="icon-xs" variant="ghost" aria-label="Edit mark" onClick={() => start(own)}>
                        <Pencil />
                      </Button>
                      <ConfirmRemoveButton
                        label={'Remove ' + own.title}
                        question="Remove this mark?"
                        onConfirm={() => {
                          save(links.filter((a) => a.id !== own.id))
                          select('')
                        }}
                      />
                    </>
                  )}
                </div>
              ))}
              <p>
                Select a number to find its match. Select it again to zoom in. Pins mark subjects or nearby areas. The
                camera can be elsewhere.
              </p>
            </section>
          </div>
        )}
        {!draft && <FrameFiles links={links} save={save} openFile={openFile} linked={linked} />}
      </div>
    </DialogShell>
  )
}
