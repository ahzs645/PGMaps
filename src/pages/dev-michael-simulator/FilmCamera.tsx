import { useEffect, useMemo, useState } from 'react'
import { useAtom, useAtomValue } from '@effect/atom-react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { CameraFiles } from '@/components/photo-matching/CameraFiles'
import { Button } from '@/components/ui/button'
import { CheckboxField } from '@/components/ui/form-field'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { IconButton } from './Dashboard'
import type { TripController } from './controller'
import { clockText } from './core/route'
import { FILM_DURATION } from './core/trip'
import { cameraCaseAt, eyeHeight } from './matching/camera'
import {
  filmCameraAt,
  filmedThere,
  inPlayingOrder,
  sceneTime,
  shotAt,
  sortCameras,
  type FilmShot,
} from './matching/film'
import { addedAtom, bundledAtom } from './state/atlas'
import { filmStartsAtom, followedAtom, followFilmAtom, noFilm } from './state/film'
import { keptCamerasAtom, loadedCamerasAtom } from './state/frames'
import { hudAtom, type Elevations } from './state/trip'

const fileName = 'trip-film-cameras.json'
const size = { width: 1280, height: 720 }

// Just inside the cut, wherever the browser lands.
const startOf = (shot: FilmShot) => shot.from + 0.03

/** The film on one side, the simulator through the same camera on the other. */
export function FilmCamera(props: { driver: TripController; grid: Elevations | null }) {
  const src = useAtomValue(hudAtom, (ui) => (ui.filmCamera && ui.replay && !ui.map ? ui.mediaURL : ''))
  return src && props.grid ? <Follow key={src} src={src} driver={props.driver} grid={props.grid} /> : null
}

function Follow({ driver, grid, src }: { driver: TripController; grid: Elevations; src: string }) {
  const { time, playing, scaleVideo, duration } = useAtomValue(hudAtom)
  const [starts, setStarts] = useAtom(filmStartsAtom)
  const kept = useAtomValue(keptCamerasAtom)
  const added = useAtomValue(addedAtom)
  const bundled = useAtomValue(bundledAtom)
  const all = useAtomValue(followedAtom)
  const { shots, tried } = all.src === src ? all : noFilm
  const [opened, open] = useOwnedRun(loadedCamerasAtom)
  const [run, follow] = useOwnedRun(followFilmAtom)
  const [only, setOnly] = useState(true)
  const estimates = (added ?? bundled)?.estimates
  const cameras = useMemo(() => {
    const byTime = new Map([...(estimates ?? []), ...starts].map((c) => [c.time, c]))
    for (const { time, pose, src: owner } of kept) if (owner === src) byTime.set(time, { time, pose })
    return [...byTime.values()].filter(({ pose }) => filmedThere(eyeHeight(pose, grid)))
  }, [estimates, starts, kept, src, grid])
  const file = settledSuccess(opened)
  useEffect(() => {
    if (file) setStarts(file)
  }, [file, setStarts])

  // The place in the film only sets the order when following starts.
  const [from] = useState(time)
  const scale = scaleVideo && duration ? duration / FILM_DURATION : 1
  useEffect(() => {
    if (cameras.length) follow({ src, scale, grid, cameras: inPlayingOrder(cameras, from) })
  }, [cameras, src, scale, grid, from, follow])

  useEffect(() => {
    driver.lookThrough((t) => {
      const on = shotAt(shots, t)
      const pose = on && filmCameraAt([on], t)
      return pose ? { pose: { ...pose, eye: eyeHeight(pose, grid) }, time: sceneTime(on, t) } : null
    })
    return () => driver.lookThrough(undefined)
  }, [driver, shots, grid])

  const singles = useMemo(() => sortCameras(cameras).single, [cameras])
  const waiting = singles.filter((c) => !tried.includes(c.time)).length
  const shot = shotAt(shots, time)
  const next = shots.find((s) => s.from > time + 0.07)
  const previous = shots.findLast((s) => s.to < time - 0.07)
  useEffect(() => {
    if (!playing || !only || shot || !shots.length) return
    if (next) driver.seek(startOf(next))
    else if (!waiting) driver.play()
  }, [playing, only, shot, next, waiting, shots, driver])

  const error = failureText(opened, 'Could not read these cameras.') ?? failureText(run, 'Could not follow the film.')
  const status = shot
    ? 'Following the film’s camera'
    : !cameras.length
      ? 'Open your matched cameras to begin'
      : !shots.length && waiting
        ? 'Finding the first shot…'
        : 'No matched camera here. Showing the chase view'
  return (
    <section className="ms-follow" aria-label="Film camera">
      <strong role="status" data-on={!!shot}>
        {status}
      </strong>
      {!!shots.length && (
        <div className="ms-follow-shots">
          <IconButton
            title="Previous matched shot"
            action={() => driver.seek(startOf(previous ?? shots[shots.length - 1]))}
          >
            <ChevronLeft />
          </IconButton>
          <span>
            {shot
              ? `Shot ${shots.indexOf(shot) + 1} of ${shots.length}`
              : next
                ? 'Next at ' + clockText(next.from)
                : shots.length + ' shots'}
          </span>
          <IconButton title="Next matched shot" action={() => driver.seek(startOf(next ?? shots[0]))}>
            <ChevronRight />
          </IconButton>
        </div>
      )}
      <CheckboxField label="Matched shots only" checked={only} onCheckedChange={setOnly} />
      {waiting > 0 && !error && (
        <small>
          Following shots: {singles.length - waiting} of {singles.length}
        </small>
      )}
      <CameraFiles
        cameras={shots.flatMap((s) => s.cameras).map(cameraCaseAt)}
        fileName={fileName}
        onOpen={(files) => open({ file: files[0], size })}
      />
      <Button size="xs" touchSize="default" variant="ghost" onClick={() => driver.filmCamera(false)}>
        <X />
        Close
      </Button>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
