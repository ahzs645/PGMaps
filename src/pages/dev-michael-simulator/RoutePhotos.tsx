import { useAtomValue } from '@effect/atom-react'
import { useCallback, useMemo, useState } from 'react'
import { Camera, Crosshair, Film, Images } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { defineTableSource } from '@/components/map/useMapTable'
import { MapMarker, MarkerContent } from '@/components/ui/map'
import type { TripController } from './controller'
import { references } from './core/observations'
import { FILM_DURATION } from './core/trip'
import { clockText } from './core/route'
import { exactTime, horizontalView } from './matching/camera'
import { CameraDirection } from './matching/CameraDirection'
import { SpotStrip } from './matching/SpotStrip'
import { frameIndex, nearbyFrame, spotId, spotsFor, type Sighting } from './matching/spots'
import { addedAtom, bundledAtom, personalAtom } from './state/atlas'
import { keptCamerasAtom } from './state/frames'
import type { Hud } from './state/trip'

const stamp = (t: number) => (Number.isInteger(t) ? clockText(t) : exactTime(t))
const evidence = new Map(references.map((ref) => [ref.key, ref]))
const noSpots = frameIndex([])

function photoTable(rows: Sighting[]) {
  return defineTableSource<Sighting>({
    id: 'frames',
    label: 'Photo details',
    color: '#fff4d5',
    rows,
    getRowId: (s) => s.key,
    getRowCenter: (s) => s.point,
    columns: [
      { id: 'time', header: 'Film time', getValue: (s) => stamp(s.time), getSortValue: (s) => s.time, width: 105 },
      { id: 'place', header: 'Subject pin', getValue: (s) => s.place, width: 186 },
      { id: 'detail', header: 'Picture detail', getValue: (s) => s.title, width: 224 },
      { id: 'evidence', header: 'Evidence', getValue: (s) => s.label, width: 174 },
      { id: 'x', header: 'Picture x (%)', type: 'numeric', getValue: (s) => s.x },
      { id: 'y', header: 'Picture y (%)', type: 'numeric', getValue: (s) => s.y },
      { id: 'latitude', header: 'Latitude', type: 'numeric', getValue: (s) => s.point[1] },
      { id: 'longitude', header: 'Longitude', type: 'numeric', getValue: (s) => s.point[0] },
    ],
    exportFileName: 'nevada-subjects',
  })
}

/** The main map, filmstrip and Frames all work from the same set of visible
 * subject pins. Selecting a visit seeks the edit and leaves Drive paused. */
export function useRoutePhotos(ui: Hud, driver: TripController) {
  const [visible, setVisible] = useState(false)
  const added = useAtomValue(addedAtom)
  const bundled = useAtomValue(bundledAtom)
  const kept = useAtomValue(keptCamerasAtom)
  const links = useAtomValue(personalAtom)
  const pack = ui.mediaURL ? null : (added ?? bundled)
  const src = ui.mediaURL || pack?.src || ''
  const scale = ui.mediaURL && ui.scaleVideo ? ui.duration / FILM_DURATION : 1
  const times = pack?.times
  const index = useMemo(() => (visible ? frameIndex(spotsFor(links, times)) : noSpots), [visible, links, times])
  const tables = useMemo(() => [photoTable(index.hits)], [index])
  const active = nearbyFrame(index.hits, ui.time, driver.frameKey)
  const camera = active && kept.find((c) => c.src === src && c.time === active.time)
  const pose = camera?.pose ?? pack?.estimates?.find((c) => c.time === active?.time)?.pose
  const note = active && (evidence.get(active.key)?.note ?? links.find((link) => link.id === active.key)?.note)
  const open = useCallback(
    (hit: Sighting) => {
      driver.seekDetail(hit.time, hit.key)
    },
    [driver],
  )
  const exact = active && Math.abs(active.time - ui.time) < 0.0005
  return { visible, setVisible, active, exact, index, open, tables, note, pose, proposed: !camera, src, scale }
}

export type RoutePhotos = ReturnType<typeof useRoutePhotos>

export function PhotoMarkers({ photos, driver }: { photos: RoutePhotos; driver: TripController }) {
  const { active, pose, proposed, exact } = photos
  if (!active) return null
  return (
    <>
      {exact && pose && <CameraDirection pose={pose} proposed={proposed} />}
      <MapMarker longitude={active.point[0]} latitude={active.point[1]} anchor="bottom" offset={[0, -18]}>
        <MarkerContent>
          <button
            type="button"
            className="ms-picked ms-shot"
            title={active.title}
            onClick={() => driver.frames(active.time, false, active.key)}
          >
            <Images size={14} /> {stamp(active.time)} · {active.place}
          </button>
        </MarkerContent>
      </MapMarker>
    </>
  )
}

export function PhotoJournal({
  photos,
  driver,
  showStrip,
  locate,
}: {
  photos: RoutePhotos
  driver: TripController
  showStrip: boolean
  locate: (hit: Sighting) => void
}) {
  const { index, active, src, scale, note, pose, proposed, exact } = photos
  const direction = pose && horizontalView(pose)
  const total = index.spots.length
  return (
    <>
      <div className="ms-route-header">
        <div className="ms-eyebrow">
          <b>Nevada</b>
          <span>
            {total} places · {index.hits.length} details
          </span>
        </div>
        <h2>Photo pins</h2>
        <p>Select a pin or visit to seek the film. The arrow tracks the mower.</p>
      </div>
      {active ? (
        <section className="ms-stop ms-photo-journal" aria-label="Photos on the route">
          <div className="ms-tag">
            <Images />
            {exact ? 'At this time' : 'Nearest frame'}
            <span>{stamp(active.time)}</span>
          </div>
          <h3>{active.title}</h3>
          <div className="ms-photo-tools">
            <Button
              variant="ghost"
              size="sm"
              className="ms-primary"
              onClick={() => driver.frames(active.time, false, active.key)}
            >
              <Images />
              View frame
            </Button>
            <Button variant="outline" size="sm" onClick={() => locate(active)}>
              <Crosshair />
              Locate
            </Button>
            <Button
              variant="outline"
              size="sm"
              aria-label="Watch from this frame"
              title="Watch from this frame"
              onClick={() => {
                photos.open(active)
                driver.map(false)
                driver.play()
              }}
            >
              <Film />
            </Button>
          </div>
          {showStrip && (
            <SpotStrip
              journal
              spots={index.spots}
              active={spotId(active.point)}
              selected={active.key}
              origin={active.point}
              search={null}
              clues={false}
              src={src}
              scale={scale}
              go={(_time, key) => {
                const hit = index.byKey.get(key)
                if (hit) locate(hit)
              }}
            />
          )}
          {direction && (
            <Button
              variant="ghost"
              size="xs"
              className="ms-sync"
              onClick={() => driver.frames(active.time, true, active.key)}
            >
              <Camera />
              {proposed ? 'Proposed' : 'Kept'} camera · {Math.round(direction.bearing)}° · {Math.round(direction.hfov)}°
              view
            </Button>
          )}
          <p>
            <b>{active.label}</b>
            {note && ' · ' + note}
          </p>
          {!src && <p className="ms-estimate">Open the stills ZIP in Frames or link a video to see the pictures.</p>}
        </section>
      ) : (
        <div className="ms-stop">
          <p>No marks available for this set of pictures.</p>
        </div>
      )}
    </>
  )
}
