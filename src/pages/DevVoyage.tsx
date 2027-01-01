import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, Info, Library, Pause, Play, Repeat, RotateCcw, Ship, SkipBack, Video } from 'lucide-react'
import { Link, useInRouterContext } from 'react-router-dom'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { Badge } from '@/components/ui/badge'
import { InlineAlert, MapOverlay, MapPanelTitle } from '@/components/ui/map-panels'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { SelectField } from '@/components/ui/form-field'
import { FullscreenButton, useElementFullscreen } from '@/components/ui/fullscreen-panel'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import Clearance from './dev-voyage/Clearance'
import Riverbed from './dev-voyage/Riverbed'
import RouteMap from './dev-voyage/RouteMap'
import { clock, DRAUGHT, DURATION, frameAt, type Frame, VIDEO } from './dev-voyage/voyage'
import './dev-voyage/voyage.css'

function DataNotes({ container }: { container: HTMLElement | null }) {
  const [open, setOpen] = useState(false)
  return (
    <DialogShell
      portalContainer={container}
      open={open}
      onOpenChange={setOpen}
      size="md"
      title="About this voyage"
      trigger={
        <Button
          variant="outline"
          size="field"
          touchSize="default"
          aria-label="About this voyage"
          title="About this voyage"
        >
          <Info />
          <span className="hidden lg:inline">Data notes</span>
        </Button>
      }
    >
      <div className="space-y-3 text-sm leading-relaxed">
        <InlineAlert tone="warning" title="Illustration only. Do not use for navigation." />
        <p>
          The bow camera is a crop of the accelerated OptiRiver recording on the Scheldt River approaching Kallo Lock at
          the Port of Antwerp. Times refer to the clip.
        </p>
        <p>
          Speed, heading, water level and charted depth are interpolated from readings visible in the recording. The
          track follows the inset map approximately. The original credits MDK Vlaamse Hydrografie via OptiRiver for
          depth.
        </p>
        <p>
          The 3D view models the riverbed between the track and mapped banks. Vertical relief is exaggerated. The
          colours show metres below lowest astronomical tide (LAT). Grey-blue water outside the model has no depth
          estimate.
        </p>
        <p>
          <strong>Under-keel clearance</strong> equals charted depth plus water level above LAT minus vessel draught.
          The original draught is {DRAUGHT} m. Adjusting it changes the calculation throughout the replay. A zero or
          negative reading indicates contact in the model.
        </p>
        <p>
          Shoreline and map ©{' '}
          <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            OpenStreetMap contributors
          </a>{' '}
          via{' '}
          <a className="underline" href="https://openfreemap.org/" target="_blank" rel="noreferrer">
            OpenFreeMap
          </a>{' '}
          and{' '}
          <a className="underline" href="https://openmaptiles.org/" target="_blank" rel="noreferrer">
            OpenMapTiles
          </a>
          .
        </p>
      </div>
    </DialogShell>
  )
}

const dial = (
  <svg viewBox="-60 -60 120 120" aria-hidden="true">
    {Array.from({ length: 60 }, (_, i) => (
      <path
        key={i}
        d={i % 5 ? 'M0 -56V-53' : 'M0 -56V-50'}
        className={i % 5 ? 'stroke-muted-foreground' : 'stroke-foreground'}
        strokeWidth={i % 5 ? 1 : 1.6}
        transform={`rotate(${i * 6})`}
      />
    ))}
    <g textAnchor="middle" className="fill-muted-foreground" fontSize={10} fontWeight={600}>
      <text y="-38" className="fill-foreground">
        N
      </text>
      <text y="46">S</text>
      <text x="-43" y="4">
        W
      </text>
      <text x="43" y="4">
        E
      </text>
    </g>
  </svg>
)

function Compass({ frame }: { frame: Frame }) {
  return (
    <MapOverlay
      position="bottom-right"
      className="voyage-compass flex aspect-square flex-col items-center justify-center rounded-full bg-background/95 leading-tight shadow-md"
    >
      {dial}
      <svg viewBox="-60 -60 120 120" aria-hidden="true">
        <path
          transform={`rotate(${frame.heading})`}
          d="M0 -60L-6 -46L0 -49L6 -46Z"
          className="fill-orange-600 stroke-background dark:fill-orange-400"
          strokeWidth=".8"
        />
      </svg>
      <strong className="text-[1.9em] font-semibold tracking-tight">
        <span className="sr-only">Speed </span>
        {frame.speed.toFixed(1)}
      </strong>
      <span className="text-muted-foreground">knots</span>
      <b className="mt-0.5 text-[1.1em] font-semibold">
        <span className="sr-only">Heading </span>
        {Math.round(frame.heading)}°
      </b>
    </MapOverlay>
  )
}

export default function DevVoyage() {
  const { ref, fullscreen, toggle } = useElementFullscreen<HTMLDivElement>()
  const inApp = useInRouterContext()
  const video = useRef<HTMLVideoElement>(null)
  const [dialogContainer, setDialogContainer] = useState<HTMLDivElement | null>(null)
  const [autoplay] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [loop, setLoop] = useState(true)
  const [draught, setDraught] = useState(DRAUGHT)
  const [error, setError] = useState(false)
  const frame = frameAt(time)

  // The media element is the only clock. Stalls, rate changes and seeking
  // therefore affect the film, the map and both depth views together.
  useEffect(() => {
    const player = video.current!
    if (!playing) return
    let id: number
    if (typeof player.requestVideoFrameCallback === 'function') {
      const update: VideoFrameRequestCallback = (_, metadata) => {
        if (!player.seeking) setTime(metadata.mediaTime)
        id = player.requestVideoFrameCallback(update)
      }
      id = player.requestVideoFrameCallback(update)
      return () => player.cancelVideoFrameCallback(id)
    }
    const tick = () => {
      setTime(player.currentTime)
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [playing])

  const seek = useCallback((seconds: number) => {
    const player = video.current!
    player.currentTime = seconds
    setTime(seconds)
  }, [])
  function togglePlay() {
    const player = video.current!
    if (!player.paused) player.pause()
    else {
      if (player.ended) seek(0)
      void player.play().catch((cause) => {
        if (cause.name !== 'AbortError') setError(true)
      })
    }
  }

  return (
    <div
      ref={ref}
      className="voyage grid min-w-0 gap-2 bg-background p-2 text-foreground tabular-nums md:gap-3 md:p-3"
      data-fullscreen={fullscreen || undefined}
    >
      <ToolPageHeader
        className="voyage-heading mb-0 rounded-xl border bg-card px-3 py-2 text-card-foreground [&_h1]:text-sm [&_header]:sm:items-center"
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
            <span className="sr-only items-center gap-2 md:not-sr-only md:flex md:border-r md:pr-3">
              <Ship aria-hidden="true" className="size-5" />
              Voyage replay
            </span>
            <span className="flex items-center gap-1.5 whitespace-nowrap text-sm font-medium tracking-normal">
              Scheldt River <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden="true" /> Kallo Lock
            </span>
            <Badge tone="warning" className="tracking-normal">
              <span className="hidden xl:inline">Simulation · </span>Not for navigation
            </Badge>
          </span>
        }
        aside={
          <div ref={setDialogContainer} className="flex items-center gap-1.5">
            <NumericRangeField
              label="Draught"
              className="voyage-draught space-y-0 text-xs"
              inputClassName="block h-4 cursor-pointer"
              headerClassName="gap-1"
              labelClassName="text-muted-foreground"
              valueClassName="font-semibold"
              min={1}
              max={18}
              step={0.1}
              value={draught}
              onChange={setDraught}
              unit="m"
              display={draught.toFixed(1) + ' m'}
            />
            <Button
              variant="ghost"
              size="icon-field"
              touchSize="default"
              disabled={draught === DRAUGHT}
              title="Reset draught"
              aria-label="Reset draught"
              onClick={() => setDraught(DRAUGHT)}
            >
              <RotateCcw />
            </Button>
            <DataNotes container={dialogContainer} />
            {inApp && (
              <Button asChild variant="outline" size="icon-field" touchSize="default">
                <Link to="/dev" aria-label="Dev library" title="Dev library">
                  <Library />
                </Link>
              </Button>
            )}
          </div>
        }
      />
      <section
        className="voyage-camera relative isolate overflow-hidden rounded-xl border bg-muted"
        aria-label="Bow camera"
      >
        <video
          ref={video}
          className="absolute inset-0 size-full object-cover object-bottom"
          aria-label="Bow camera on the Scheldt River"
          src={VIDEO}
          playsInline
          muted
          loop={loop}
          autoPlay={autoplay}
          preload="auto"
          onPlay={() => setPlaying(true)}
          onPause={(event) => {
            setPlaying(false)
            setTime(event.currentTarget.currentTime)
          }}
          onSeeked={(event) => setTime(event.currentTarget.currentTime)}
          onError={() => {
            setPlaying(false)
            setError(true)
          }}
        />
        <MapOverlay className="pointer-events-none px-2.5 py-1.5">
          <MapPanelTitle className="flex items-center gap-1.5 text-xs">
            <Video aria-hidden="true" className="size-4 text-muted-foreground" />
            Bow camera
          </MapPanelTitle>
        </MapOverlay>
        <Compass frame={frame} />
        {error && (
          <div className="absolute inset-0 z-20 grid place-items-center bg-background/95 p-4">
            <InlineAlert tone="error">Video unavailable. Use the timeline to explore the data.</InlineAlert>
          </div>
        )}
      </section>
      <Riverbed frame={frame} />
      <RouteMap frame={frame} seek={seek} />
      <Clearance frame={frame} draught={draught} seek={seek} />
      <div
        className="voyage-controls flex flex-wrap items-center justify-between gap-1 rounded-xl border bg-card p-2 text-card-foreground md:gap-3"
        role="group"
        aria-label="Playback"
      >
        <Button
          size="icon-sm"
          touchSize="default"
          disabled={error}
          aria-label={playing ? 'Pause' : 'Play'}
          onClick={togglePlay}
        >
          {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          touchSize="default"
          title="Return to start"
          aria-label="Return to start"
          onClick={() => seek(0)}
        >
          <SkipBack />
        </Button>
        <span className="text-xs font-medium md:text-sm">
          {clock(time)} <span className="text-muted-foreground">/ {clock(DURATION)}</span>
        </span>
        <NumericRangeField
          label="Voyage time"
          headerClassName="sr-only"
          className="order-first min-w-0 basis-full space-y-0 sm:order-none sm:mx-2 sm:flex-1"
          inputClassName="block h-6 cursor-pointer focus-visible:outline-ring"
          hideValue
          aria-valuetext={clock(time)}
          min={0}
          max={DURATION}
          step={0.01}
          value={time}
          onChange={seek}
        />
        <SelectField
          label="Playback speed"
          hideLabel
          defaultValue={1}
          onValueChange={(rate) => (video.current!.playbackRate = Number(rate))}
        >
          {[0.25, 0.5, 1, 1.5, 2].map((rate) => (
            <option key={rate} value={rate}>
              {rate}×
            </option>
          ))}
        </SelectField>
        <Button
          variant={loop ? 'secondary' : 'ghost'}
          size="icon-sm"
          touchSize="default"
          aria-pressed={loop}
          aria-label="Loop voyage"
          title="Loop voyage"
          onClick={() => setLoop(!loop)}
        >
          <Repeat />
        </Button>
        <FullscreenButton title="voyage" fullscreen={fullscreen} onClick={toggle} compact />
      </div>
    </div>
  )
}
