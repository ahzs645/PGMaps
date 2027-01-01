import { useAtomValue } from '@effect/atom-react'
import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent, type RefObject } from 'react'
import {
  Columns2,
  ScanLine,
  ArrowUpRight,
  CornerUpLeft,
  Film,
  FileVideo2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  PanelBottomClose,
  PanelBottomOpen,
  SkipBack,
  SkipForward,
  Tractor,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useClipSize } from './useClipSize'
import { ReplayStill } from './ReplayStill'
import { IconButton } from './Dashboard'
import { hudAtom } from './state/trip'
import { filmNote } from './core/film'
import { clamp, clockText, stages } from './core/route'
import { FILM_DURATION, stops } from './core/trip'
import type { TripController } from './controller'

type Props = { driver: TripController }
type FileProps = { openFile: () => void }

export function FilePicker({ driver, input }: Props & { input: RefObject<HTMLInputElement | null> }) {
  const select = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0]
    if (file) driver.attach(file)
    e.currentTarget.value = ''
  }
  return (
    <input
      type="file"
      hidden
      ref={input}
      accept="video/*,.mp4,.m4v,.webm"
      onChange={select}
      aria-label="Choose a local video"
    />
  )
}

export function Clip({ driver, video }: Props & { video: RefObject<HTMLVideoElement | null> }) {
  const state = useAtomValue(hudAtom)
  const { small, large, show: reveal, hide, resize } = useClipSize(state.map, state.mediaURL)
  const [waiting, wait] = useState(false)
  const show = state.video && state.replay
  const beside = state.filmCamera && !state.map
  const tucked = small && !beside
  return (
    <>
      {state.replay && !state.video && <ReplayStill driver={driver} time={state.time} map={state.map} />}
      <div
        className={
          'ms-clip' +
          (large && !beside ? ' is-large' : '') +
          (state.map ? ' on-map' : '') +
          (tucked ? ' is-tucked' : '')
        }
        hidden={!show}
      >
        <video
          ref={video}
          aria-label="Linked trip video"
          playsInline
          preload="auto"
          onClick={driver.play}
          onLoadStart={() => wait(true)}
          onSeeking={() => wait(true)}
          onSeeked={() => wait(false)}
          onLoadedData={() => wait(false)}
          onWaiting={() => wait(true)}
          onPlaying={() => wait(false)}
          onCanPlay={() => wait(false)}
        />
        {show && !tucked && waiting && (
          <b role="status" className="ms-buffer">
            Loading {clockText(state.time)}…
          </b>
        )}
        <div>
          {tucked ? (
            <Button size="sm" touchSize="default" aria-label="Show linked video" variant="ghost" onClick={reveal}>
              <PanelBottomOpen />
              {clockText(state.time)}
            </Button>
          ) : (
            <>
              <span>{clockText(state.time)}</span>
              <IconButton action={() => driver.frames(state.time, true)} title="Match frame to terrain">
                <ScanLine />
              </IconButton>
              {!state.map && (
                <IconButton
                  action={() => driver.filmCamera()}
                  title="Follow the film’s camera"
                  pressed={state.filmCamera}
                >
                  <Columns2 />
                </IconButton>
              )}
              {!beside && (
                <>
                  <IconButton action={hide} title="Hide video picture">
                    <PanelBottomClose />
                  </IconButton>
                  <IconButton action={resize} title={large ? 'Shrink video' : 'Enlarge video'}>
                    {large ? <Minimize2 /> : <Maximize2 />}
                  </IconButton>
                </>
              )}
              <IconButton action={driver.detach} title="Unlink video">
                <X />
              </IconButton>
            </>
          )}
        </div>
      </div>
    </>
  )
}

const markers = stages.map((stage) => (
  <i key={stage.chapter} style={{ left: (stage.start / FILM_DURATION) * 100 + '%' }} data-team={stage.chapter < 10} />
))
const rateText = (rate: number) => rate + '×'

function Scrub({ driver }: Props) {
  const { time } = useAtomValue(hudAtom)
  const [hint, setHint] = useState<number | null>(null)
  const hover = (e: PointerEvent<HTMLInputElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    setHint(clamp((e.clientX - box.x) / box.width) * FILM_DURATION)
  }
  const percent = (time / FILM_DURATION) * 100 + '%'
  return (
    <div className="ms-scrubber">
      <div className="ms-track">
        <div style={{ width: percent }} />
        {markers}
        <b style={{ left: percent }} />
      </div>
      <input
        type="range"
        className="ms-range"
        aria-label="Film timeline"
        aria-valuetext={clockText(time)}
        min={0}
        max={FILM_DURATION}
        step={0.01}
        value={time}
        onPointerMove={hover}
        onPointerDown={hover}
        onPointerLeave={() => setHint(null)}
        onPointerUp={() => setHint(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault()
            driver.skip((e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 30 : 5))
          }
        }}
        onChange={(e) => driver.seek(Number(e.target.value))}
      />
      {hint !== null && (
        <div className="ms-tip" style={{ left: 'clamp(5rem, ' + (hint / FILM_DURATION) * 100 + '%, 100% - 5rem)' }}>
          <b>{clockText(hint)}</b> {filmNote(hint).title}
        </div>
      )}
    </div>
  )
}

export function Timeline({ driver, openFile }: Props & FileProps) {
  const { time, replay, playing, rate, video, practice, map, run } = useAtomValue(hudAtom)
  const pos = replay ? filmNote(time) : null
  const stage = pos?.stage ?? stages[stops[run.index].chapter]
  const play = playing ? 'Pause replay' : 'Play replay'
  return (
    <footer className="ms-film" aria-label="Video timeline">
      <div className="ms-player">
        <IconButton title="Previous chapter" action={() => driver.chapter(-1)}>
          <SkipBack fill="currentColor" />
        </IconButton>
        <Button variant="ghost" size="icon" title={play} className="ms-play" aria-label={play} onClick={driver.play}>
          {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </Button>
        <IconButton title="Next chapter" action={() => driver.chapter(1)}>
          <SkipForward fill="currentColor" />
        </IconButton>
      </div>
      <div className="ms-clock">
        <span>
          <Film size={13} />
          {video ? 'Linked video' : 'Film timeline'}
        </span>
        <strong>
          {clockText(time)} <small>/ {clockText(FILM_DURATION)}</small>
        </strong>
      </div>
      <div className="ms-line">
        <div className="ms-labels">
          <span>
            {pos?.day ?? stage.day} <i>/</i> {stage.title}
          </span>
          <span className="ms-solo">Solo ride</span>
          <span>
            Las Vegas <ArrowUpRight size={12} />
          </span>
        </div>
        <Scrub driver={driver} />
      </div>
      <div className="ms-media-tools">
        <Button
          variant="ghost"
          size="field"
          title="Change replay speed"
          aria-label="Change replay speed"
          className="ms-rate"
          onClick={driver.rate}
        >
          {rateText(rate)}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="ms-file"
          onClick={() => (video ? driver.panel('video') : openFile())}
          aria-label={video ? 'Linked video settings' : 'Link video'}
          title={video || 'Link the 41-minute video from this device'}
        >
          <FileVideo2 />
          <span>{video ? 'Linked' : 'Link video'}</span>
        </Button>
        {(replay || map) && (
          <Button
            variant="ghost"
            size="sm"
            className="ms-resume-drive"
            onClick={() => driver.driveMode()}
            title="Return to drive"
          >
            {practice ? <Tractor /> : <CornerUpLeft />}
            <span>Drive</span>
          </Button>
        )}
      </div>
    </footer>
  )
}

export function useLinkedVideo(driver: TripController) {
  const input = useRef<HTMLInputElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  useEffect(() => driver.mount(video.current!), [driver])
  return {
    input,
    video,
    openFile: () => {
      driver.beforeOpen()
      input.current?.click()
    },
  }
}
