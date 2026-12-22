/** A pin on the map, and routes over it: imported from a file, planned between two places or recorded here. */
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import {
  ArrowUpDown,
  Circle,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  Film,
  LocateFixed,
  MapPin,
  Pause,
  Play,
  Route,
  Square,
} from 'lucide-react'
import {
  parseTrackFile,
  simplifyTrack,
  trackIsTimed,
  trackProgress,
  trackStats,
  trackToGpx,
  type TrackPoint,
} from '@pgmaps/geo-toolkit/calculations'
import { POSTER_MARKER_STYLES, POSTER_ROUTE_STYLES, type PosterRouteStyle } from '@pgmaps/geo-toolkit/poster'
import { Button } from '@/components/ui/button'
import { ColorField } from '@/components/ui/color-field'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FileDropField } from '@/components/ui/file-drop-field'
import { FORM_INPUT_CLASS, FormField, StyledSelect } from '@/components/ui/form-field'
import { PlaybackControls } from '@/components/ui/playback-controls'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { ToolSubsection } from '@/components/ui/tool-section'
import { downloadBlob } from '@/lib/download'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import type { ClipRequest } from '@pgmaps/poster-studio/JourneyPanel'
import {
  deleteJourney,
  formatDistance,
  formatDuration,
  formatSpeed,
  MAX_VISIBLE_JOURNEYS,
  newJourneyId,
  planRoute,
  ROUTE_COLOURS,
  saveJourney,
  TRAVEL_MODES,
  type Journey,
  type Place,
  type TravelMode,
} from '@pgmaps/poster-studio/journeys'
import type { PinSettings } from '@pgmaps/poster-studio/marks'
import { Choice, Dropdown, Note, PlaceSearch, Range, TextField } from './controls'
import { slug } from './settings'

export type Replay = { journeyId: string; fraction: number }

const REPLAY_SECONDS = 16
const MAX_FILE_BYTES = 16 * 1024 * 1024
/** A longer track is thinned to a metre: it draws the same and keeps its times. */
const LONG_TRACK_POINTS = 20_000
/** A fix vaguer than this would draw a jump rather than a path. */
const MAX_ACCURACY_M = 60

const mp4Supported = () => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('video/mp4')

function currentPosition(): Promise<[number, number]> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser cannot find your location.'))
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve([coords.longitude, coords.latitude]),
      (error) =>
        reject(
          new Error(
            error.code === error.PERMISSION_DENIED
              ? 'Location access was denied. Allow it in your browser and try again.'
              : 'Your location could not be found. Try again.',
          ),
        ),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
    )
  })
}

/** The next click on the map, for one asker at a time: asking again, or leaving, lets go of the last. */
function useMapPick(map: MapLibreMap | null) {
  const cancel = useRef<(() => void) | null>(null)
  useEffect(() => () => cancel.current?.(), [map])
  return useCallback(
    (onPick: (lngLat: [number, number]) => void) => {
      cancel.current?.()
      if (!map) return
      const canvas = map.getCanvas()
      const cursor = canvas.style.cursor
      const stop = () => {
        map.off('click', click)
        canvas.style.cursor = cursor
        cancel.current = null
      }
      const click = (event: { lngLat: { lng: number; lat: number } }) => {
        stop()
        onPick([event.lngLat.lng, event.lngLat.lat])
      }
      canvas.style.cursor = 'crosshair'
      map.on('click', click)
      cancel.current = stop
    },
    [map],
  )
}

function RouteEnd({
  label,
  place,
  onPlace,
  near,
  pick,
  onMessage,
  locate = false,
}: {
  label: string
  place: Place | null
  onPlace: (place: Place | null) => void
  near: [number, number]
  pick: (onPick: (lngLat: [number, number]) => void) => void
  onMessage: (message: string | null) => void
  locate?: boolean
}) {
  return (
    <div className="space-y-1.5">
      <PlaceSearch
        label={label}
        placeholder="Address or place"
        near={near}
        chosen={place?.label}
        onPick={onPlace}
        onClear={() => onPlace(null)}
      />
      <div className="flex flex-wrap gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() => {
            onMessage(`Click the ${label.toLowerCase()} on the map.`)
            pick((center) => {
              onMessage(null)
              onPlace({
                name: 'Point on map',
                label: `Point on map (${center[1].toFixed(4)}, ${center[0].toFixed(4)})`,
                center,
                kind: 'point',
              })
            })
          }}
        >
          <Crosshair aria-hidden /> On the map
        </Button>
        {locate && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => {
              onMessage('Finding your location…')
              currentPosition().then(
                (center) => {
                  onMessage(null)
                  onPlace({ name: 'My location', label: 'My location', center, kind: 'gps' })
                },
                (error: Error) => onMessage(error.message),
              )
            }}
          >
            <LocateFixed aria-hidden /> My location
          </Button>
        )}
      </div>
    </div>
  )
}

function PlanRoute({
  map,
  near,
  onRoute,
  onMessage,
}: {
  map: MapLibreMap | null
  near: [number, number]
  onRoute: (route: Pick<Journey, 'name' | 'type' | 'track' | 'estimate'>) => Promise<void>
  onMessage: (message: string | null) => void
}) {
  const [from, setFrom] = useState<Place | null>(null)
  const [to, setTo] = useState<Place | null>(null)
  const [mode, setMode] = useState<TravelMode>('foot')
  const [planning, setPlanning] = useState(false)
  const pick = useMapPick(map)
  const find = async () => {
    if (!from || !to) return
    setPlanning(true)
    onMessage(null)
    try {
      const route = await planRoute(from.center, to.center, mode)
      await onRoute({
        name: `${from.name} → ${to.name}`,
        type: mode === 'foot' ? 'walking' : mode === 'bike' ? 'cycling' : 'driving',
        track: { points: route.coordinates.map(([lng, lat]) => ({ lng, lat })) },
        estimate: { distanceM: route.distanceM, durationS: route.durationS, mode },
      })
    } catch (error) {
      onMessage(error instanceof Error ? error.message : 'The route could not be planned.')
    } finally {
      setPlanning(false)
    }
  }
  const end = { near, pick, onMessage }
  return (
    <>
      <RouteEnd label="Starting point" place={from} onPlace={setFrom} locate {...end} />
      <RouteEnd label="Destination" place={to} onPlace={setTo} {...end} />
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={!from && !to}
        onClick={() => {
          setFrom(to)
          setTo(from)
        }}
      >
        <ArrowUpDown aria-hidden /> Swap the two
      </Button>
      <Choice label="Travel by" value={mode} options={TRAVEL_MODES} onChange={setMode} />
      <Button
        type="button"
        variant="outline"
        size="field"
        className="w-full"
        disabled={planning || !from || !to}
        onClick={() => void find()}
      >
        <Route aria-hidden /> {planning ? 'Finding the route…' : 'Find the route'}
      </Button>
      <Note>
        The two points go to FOSSGIS&rsquo;s OpenStreetMap router, and searches to Photon. Neither needs an account.
      </Note>
    </>
  )
}

function RecordRoute({
  onRecorded,
  onMessage,
}: {
  onRecorded: (points: TrackPoint[]) => Promise<void>
  onMessage: (message: string | null) => void
}) {
  const [state, setState] = useState<'idle' | 'recording' | 'paused'>('idle')
  const [points, setPoints] = useState<TrackPoint[]>([])
  const watch = useRef<number | null>(null)
  const stop = useCallback(() => {
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current)
    watch.current = null
  }, [])
  const start = () => {
    if (!navigator.geolocation) return onMessage('This browser has no GPS.')
    setState('recording')
    onMessage(null)
    watch.current = navigator.geolocation.watchPosition(
      ({ coords, timestamp }) => {
        if (coords.accuracy > MAX_ACCURACY_M) return onMessage('Waiting for an accurate position…')
        onMessage(null)
        setPoints((current) => [
          ...current,
          {
            lng: coords.longitude,
            lat: coords.latitude,
            time: timestamp,
            ...(coords.altitude !== null ? { ele: coords.altitude } : {}),
          },
        ])
      },
      (error) => {
        stop()
        setState('paused')
        onMessage(
          error.code === error.PERMISSION_DENIED
            ? 'Location access was denied. Allow it, then resume.'
            : 'The GPS signal was lost. Resume when you have a clear view of the sky.',
        )
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 },
    )
  }
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState !== 'hidden' || watch.current === null) return
      stop()
      setState('paused')
      onMessage('Recording paused while this page was hidden. Resume to go on.')
    }
    document.addEventListener('visibilitychange', hidden)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      stop()
    }
  }, [stop, onMessage])
  const reset = () => {
    stop()
    setState('idle')
    setPoints([])
  }
  return (
    <>
      <p className="flex items-center gap-2 text-xs" aria-live="polite">
        <Circle
          className={state === 'recording' ? 'h-3 w-3 fill-current text-danger' : 'h-3 w-3 text-muted-foreground'}
          aria-hidden
        />
        {state === 'idle' ? 'Not recording' : state === 'recording' ? 'Recording' : 'Paused'} · {points.length} points
        {points.length > 1 && ` · ${formatDistance(trackStats({ points }).distanceM)}`}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {state === 'recording' ? (
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => {
              stop()
              setState('paused')
            }}
          >
            <Pause aria-hidden /> Pause
          </Button>
        ) : (
          <Button type="button" variant="outline" size="xs" onClick={start}>
            <Circle aria-hidden /> {state === 'paused' ? 'Resume' : 'Start'}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={points.length < 2}
          onClick={() => {
            const recorded = points
            reset()
            void onRecorded(recorded)
          }}
        >
          <Square aria-hidden /> Finish and save
        </Button>
        <ConfirmRemoveButton
          label="Discard this recording"
          question="Discard this recording?"
          confirmLabel="Discard"
          disabled={state === 'idle' && !points.length}
          onConfirm={reset}
        />
      </div>
      <Note>Uses this device&rsquo;s GPS. Keep the page open: a hidden page stops recording.</Note>
    </>
  )
}

export function JourneyControls({
  map,
  detail,
  center,
  pinColour,
  pin,
  onPin,
  journeys,
  onJourneys,
  routeStyle,
  onRouteStyle,
  routeWidth,
  onRouteWidth,
  replay,
  onReplay,
  onClip,
  busy,
}: {
  map: MapLibreMap | null
  /** Zoom levels the street detail adds to the framing. */
  detail: number
  center: [number, number]
  /** The theme's own colour for a new pin. */
  pinColour: string
  pin: PinSettings | null
  onPin: (pin: PinSettings | null) => void
  journeys: Journey[]
  onJourneys: Dispatch<SetStateAction<Journey[]>>
  routeStyle: PosterRouteStyle
  onRouteStyle: (style: PosterRouteStyle) => void
  routeWidth: number
  onRouteWidth: (width: number) => void
  replay: Replay | null
  onReplay: Dispatch<SetStateAction<Replay | null>>
  onClip: (request: ClipRequest) => void
  busy: boolean
}) {
  const [message, setMessage] = useState<string | null>(null)
  const [way, setWay] = useState<'import' | 'plan' | 'record'>('import')
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [clip, setClip] = useState<Omit<ClipRequest, 'journeyId'>>({ seconds: 8, format: 'webm', shape: 'poster' })
  const shownCount = journeys.filter((journey) => journey.visible).length
  const full = shownCount >= MAX_VISIBLE_JOURNEYS

  const keep = (journey: Journey) =>
    saveJourney(journey).then(keepStoragePersistent, () =>
      setMessage('This browser would not store the route: it is here for this visit only.'),
    )

  const fitTo = (journey: Journey) => {
    const bounds = trackStats(journey.track).bounds
    if (!map || !bounds) return
    map.fitBounds(bounds, {
      padding: map.getContainer().clientWidth * 0.1,
      duration: 0,
      maxZoom: 16 + detail,
    })
  }

  const add = async (made: Pick<Journey, 'name' | 'kind' | 'track'> & Partial<Journey>, offset = 0) => {
    const journey: Journey = {
      id: newJourneyId(),
      color: ROUTE_COLOURS[(journeys.length + offset) % ROUTE_COLOURS.length],
      createdAt: Date.now(),
      ...made,
      visible: shownCount + offset < MAX_VISIBLE_JOURNEYS,
    }
    onJourneys((current) => [journey, ...current])
    fitTo(journey)
    await keep(journey)
  }

  const change = (journey: Journey, patch: Partial<Journey>) => {
    const next = { ...journey, ...patch }
    onJourneys((current) => current.map((entry) => (entry.id === journey.id ? next : entry)))
    void keep(next)
  }

  const importFiles = async (files: readonly File[]) => {
    setMessage(null)
    let added = 0
    for (const file of files) {
      try {
        if (file.size > MAX_FILE_BYTES) throw new Error('the file is over 16 MB.')
        const tracks = parseTrackFile(file.name, new Uint8Array(await file.arrayBuffer()))
        if (!tracks.length) throw new Error('it holds no GPS points.')
        for (const [index, track] of tracks.entries()) {
          const fileName = file.name.replace(/\.[^.]+$/, '') + (tracks.length > 1 ? ` ${index + 1}` : '')
          await add(
            {
              name: track.name ?? fileName,
              kind: 'imported',
              ...(track.type ? { type: track.type } : {}),
              track: track.points.length > LONG_TRACK_POINTS ? simplifyTrack(track, 1) : track,
            },
            added++,
          )
        }
      } catch (error) {
        setMessage(`${file.name}: ${error instanceof Error ? error.message : 'it could not be read.'}`)
      }
    }
  }

  // The replay advances on its own clock; the poster and the scrubber follow `replay`.
  const playingId = playing ? replay?.journeyId : undefined
  useEffect(() => {
    if (!playingId) return
    let frame = 0
    let last = performance.now()
    const tick = (now: number) => {
      const step = ((now - last) / 1000 / REPLAY_SECONDS) * speed
      last = now
      onReplay((current) => current && { ...current, fraction: Math.min(1, current.fraction + step) })
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playingId, speed, onReplay])
  useEffect(() => {
    if (playing && replay && replay.fraction >= 1) setPlaying(false)
  }, [playing, replay])

  const replayed = replay && journeys.find((journey) => journey.id === replay.journeyId)
  const progress = replay && replayed ? trackProgress(replayed.track, replay.fraction) : null
  const startTime = replayed?.track.points[0]?.time
  const elapsed =
    replayed && progress && trackIsTimed(replayed.track) && progress.time != null && startTime != null
      ? formatDuration(progress.time - startTime)
      : null

  const centre = () => map?.getCenter().toArray() as [number, number]
  return (
    <>
      <ToolSubsection title="Pin">
        {pin ? (
          <>
            <Choice
              label="Shape"
              value={pin.style}
              options={POSTER_MARKER_STYLES}
              onChange={(style) => onPin({ ...pin, style })}
            />
            <TextField
              label="Label"
              value={pin.label}
              maxLength={40}
              placeholder="Our home"
              onValueChange={(label) => onPin({ ...pin, label })}
            />
            <FormField label="Colour" group>
              <ColorField
                label="Pin colour"
                value={pin.color}
                presets={ROUTE_COLOURS}
                resetLabel="Use the theme's colour"
                onChange={(color) => onPin({ ...pin, color: color ?? pinColour })}
              />
            </FormField>
            <div className="flex gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={!map}
                onClick={() => onPin({ ...pin, lngLat: centre() })}
              >
                <Crosshair aria-hidden /> Move to the centre
              </Button>
              <Button type="button" variant="ghost" size="xs" onClick={() => onPin(null)}>
                Remove the pin
              </Button>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={!map}
              onClick={() => onPin({ lngLat: centre(), style: 'heart', label: '', color: pinColour })}
            >
              <MapPin aria-hidden /> Pin the centre
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={!map}
              onClick={() => {
                setMessage('Finding your location…')
                currentPosition().then(
                  (lngLat) => {
                    setMessage(null)
                    onPin({ lngLat, style: 'pin', label: 'I am here', color: pinColour })
                    map?.setCenter(lngLat)
                  },
                  (error: Error) => setMessage(error.message),
                )
              }}
            >
              <LocateFixed aria-hidden /> Pin where I am
            </Button>
          </div>
        )}
      </ToolSubsection>

      <ToolSubsection
        title="Add a route"
        help="From a watch: in Garmin Connect open the activity, then Export to GPX or Export Original. In Strava, the activity's menu has Export GPX."
      >
        <SegmentedControl
          label="Add a route by"
          size="sm"
          value={way}
          options={[
            { value: 'import', label: 'Import' },
            { value: 'plan', label: 'Plan' },
            { value: 'record', label: 'Record' },
          ]}
          onChange={setWay}
        />
        {way === 'import' && (
          <>
            <FileDropField
              label="Activity"
              accept=".gpx,.tcx,.fit,application/gpx+xml"
              filesLabel="Choose a file"
              onFiles={(files) => importFiles(files.map(({ file }) => file))}
            />
            <Note>GPX, TCX or FIT, up to 16 MB. Read in this browser; nothing is uploaded.</Note>
          </>
        )}
        {way === 'plan' && (
          <PlanRoute
            map={map}
            near={center}
            onRoute={(route) => add({ ...route, kind: 'planned' })}
            onMessage={setMessage}
          />
        )}
        {/* Kept mounted: a recording goes on while another way is looked at. */}
        <div className={way === 'record' ? 'space-y-2' : 'hidden'}>
          <RecordRoute
            onRecorded={(points) =>
              add({
                name: `Recorded ${new Date(points[0].time ?? Date.now()).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`,
                kind: 'recorded',
                track: { points },
              })
            }
            onMessage={setMessage}
          />
        </div>
        {message && <Note role="status">{message}</Note>}
      </ToolSubsection>

      {journeys.length > 0 && (
        <ToolSubsection title="Routes">
          <ul className="space-y-1.5" aria-label="Routes">
            {journeys.map((journey) => {
              const stats = trackStats(journey.track)
              return (
                <li key={journey.id} className="space-y-1 rounded-md border p-2" data-journey={journey.kind}>
                  <div className="flex items-center gap-2">
                    <ColorField
                      label={`Colour of ${journey.name}`}
                      value={journey.color}
                      presets={ROUTE_COLOURS}
                      presetDisplay="picker"
                      resettable={false}
                      onChange={(color) => color && change(journey, { color })}
                    />
                    <input
                      className={FORM_INPUT_CLASS}
                      aria-label="Route name"
                      value={journey.name}
                      onChange={(event) => change(journey, { name: event.target.value })}
                    />
                  </div>
                  <p className="text-2xs text-muted-foreground">
                    {[
                      formatDistance(stats.distanceM),
                      stats.durationMs > 0 &&
                        `${formatDuration(stats.durationMs)} · ${formatSpeed(stats.averageSpeed, journey.type)}`,
                      journey.estimate && `about ${formatDuration(journey.estimate.durationS * 1000)}`,
                      stats.ascentM > 0 && `${Math.round(stats.ascentM)} m up`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={journey.visible ? `Hide ${journey.name}` : `Show ${journey.name}`}
                      title={!journey.visible && full ? `${MAX_VISIBLE_JOURNEYS} routes show at once` : undefined}
                      disabled={!journey.visible && full}
                      onClick={() => change(journey, { visible: !journey.visible })}
                    >
                      {journey.visible ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Replay ${journey.name}`}
                      disabled={!journey.visible}
                      onClick={() => {
                        onReplay({ journeyId: journey.id, fraction: 0 })
                        setPlaying(true)
                        fitTo(journey)
                      }}
                    >
                      <Play aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Download ${journey.name} as GPX`}
                      onClick={() =>
                        downloadBlob(
                          new Blob([trackToGpx({ ...journey.track, name: journey.name })], {
                            type: 'application/gpx+xml',
                          }),
                          `${slug(journey.name)}.gpx`,
                        )
                      }
                    >
                      <Download aria-hidden />
                    </Button>
                    <ConfirmRemoveButton
                      label={`Remove ${journey.name}`}
                      question="Remove this route from this browser?"
                      className="ml-auto"
                      onConfirm={() => {
                        onJourneys((current) => current.filter((entry) => entry.id !== journey.id))
                        if (replay?.journeyId === journey.id) onReplay(null)
                        deleteJourney(journey.id).catch(() => setMessage('This browser would not remove the route.'))
                      }}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
          <Dropdown label="Line" value={routeStyle} options={POSTER_ROUTE_STYLES} onChange={onRouteStyle} />
          <Range label="Line width" unit="px" min={1} max={8} step={0.5} value={routeWidth} onChange={onRouteWidth} />
        </ToolSubsection>
      )}

      {replay && replayed && progress && (
        <ToolSubsection title="Replay">
          <p className="truncate text-xs font-medium">{replayed.name}</p>
          <PlaybackControls
            mode="continuous"
            label="Route replay"
            seekLabel="Position along the route"
            max={1000}
            value={Math.round(replay.fraction * 1000)}
            valueText={formatDistance(progress.distanceM)}
            valueLabel={
              <span data-testid="replay-readout">
                {formatDistance(progress.distanceM)}
                {elapsed && ` · ${elapsed}`}
              </span>
            }
            onValueChange={(value) => onReplay({ ...replay, fraction: value / 1000 })}
            playing={playing}
            onPlayingChange={(next) => {
              if (next && replay.fraction >= 1) onReplay({ ...replay, fraction: 0 })
              setPlaying(next)
            }}
          />
          <FormField label="Speed" group>
            <StyledSelect
              aria-label="Replay speed"
              value={String(speed)}
              options={[0.5, 1, 2, 4].map((value) => ({ value: String(value), label: `${value}×` }))}
              onValueChange={(value) => setSpeed(Number(value))}
            />
          </FormField>
          <Choice<ClipRequest['shape']>
            label="Clip shape"
            value={clip.shape}
            options={[
              { id: 'poster', label: 'Poster' },
              { id: 'square', label: 'Square' },
              { id: 'story', label: 'Story' },
            ]}
            onChange={(shape) => setClip({ ...clip, shape })}
          />
          <Choice
            label="Clip length"
            value={String(clip.seconds)}
            options={['5', '8', '12'].map((id) => ({ id, label: `${id} s` }))}
            onChange={(seconds) => setClip({ ...clip, seconds: Number(seconds) })}
          />
          <Choice<ClipRequest['format']>
            label="Clip format"
            value={clip.format}
            options={[
              { id: 'webm', label: 'WebM' },
              {
                id: 'mp4',
                label: 'MP4',
                disabled: !mp4Supported(),
                title: mp4Supported() ? undefined : 'This browser cannot record MP4',
              },
            ]}
            onChange={(format) => setClip({ ...clip, format })}
          />
          <Button
            type="button"
            variant="outline"
            size="field"
            className="w-full"
            disabled={busy}
            onClick={() => onClip({ ...clip, journeyId: replayed.id })}
          >
            <Film aria-hidden /> Download the clip
          </Button>
          <TextButton
            onClick={() => {
              setPlaying(false)
              onReplay(null)
            }}
          >
            Show the whole route
          </TextButton>
        </ToolSubsection>
      )}
    </>
  )
}
