import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ChevronDown, Pause, Play, Repeat, Clock3 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { timeLabel, dateLabel, progressIndex, tickIndexes, type TimeZone } from './time'

type TimelineProps = {
  times: readonly number[]
  index: number
  onSeek: (index: number) => void
  clock: string
  clocks: { value: string; label: string }[]
  onClockChange: (clock: string) => void
  zone: TimeZone
  setZone: (zone: TimeZone) => void
  daily: boolean
  busy: boolean
  manualOnly?: boolean
  playing: boolean
  setPlaying: (playing: boolean) => void
  hidden: boolean
}

function trackCapacity(el: HTMLElement) {
  return Math.max(2, Math.floor(el.clientWidth / 98))
}

function Track({
  times,
  zone,
  index,
  onSeek,
  daily,
}: Pick<TimelineProps, 'times' | 'zone' | 'index' | 'onSeek' | 'daily'>) {
  const ref = useRef<HTMLDivElement>(null)
  const [capacity, setCapacity] = useState(6)
  useEffect(() => {
    const el = ref.current!
    const observer = new ResizeObserver(() => setCapacity(trackCapacity(el)))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const last = times.length - 1
  const ticks = tickIndexes(times.length, capacity, true)
  const pct = last > 0 ? (index / last) * 100 : 0
  const longSteps = last > 0 && times[last] - times[0] > last * 12 * 3600_000
  return (
    <div ref={ref} className="ws-track">
      <div className="ws-trough">
        <div className="ws-progress" style={{ width: pct + '%' }} />
        {tickIndexes(times.length, Math.max(10, capacity * 9)).map((i) => (
          <i
            key={i}
            data-major={ticks.includes(i) || undefined}
            style={{ left: (i / Math.max(1, last)) * 100 + '%' }}
          />
        ))}
        <input
          type="range"
          aria-label="Timeline"
          min="0"
          max={Math.max(0, last)}
          step="1"
          value={Math.max(0, index)}
          aria-valuetext={index >= 0 ? timeLabel(times[index], zone, daily) : 'No frames'}
          disabled={last < 1}
          onChange={(e) => onSeek(Number(e.target.value))}
        />
      </div>
      <div className="ws-track-labels">
        {ticks.map((i, j) => {
          const day = dateLabel(times[i], zone, 'day')
          const newDay = j === 0 || day !== dateLabel(times[ticks[j - 1]], zone, 'day')
          return (
            <button
              type="button"
              key={i}
              style={{ left: (i / Math.max(last, 1)) * 100 + '%' }}
              title={timeLabel(times[i], zone, daily)}
              aria-label={'Show ' + timeLabel(times[i], zone, daily)}
              data-current={i === index || undefined}
              onClick={() => onSeek(i)}
            >
              {newDay && !longSteps && <span>{day} </span>}
              {dateLabel(times[i], zone, longSteps ? 'day' : 'hour')}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function Timeline({
  times,
  index,
  onSeek,
  clock,
  clocks,
  onClockChange,
  zone,
  setZone,
  daily,
  busy,
  playing,
  setPlaying,
  hidden,
  manualOnly = false,
}: TimelineProps) {
  const [speed, setSpeed] = useState(1)
  const [loop, setLoop] = useState(true)
  const multiple = times.length > 1
  const first = index === 0
  const last = index === times.length - 1
  function seek(next: number) {
    setPlaying(false)
    onSeek(next)
  }
  function advance(delta: number) {
    seek(progressIndex(index, delta, times.length, loop))
  }
  function toggle() {
    if (!multiple || manualOnly) return
    if (!playing && last) onSeek(0)
    setPlaying(!playing)
  }

  // A new render (e.g. a station update) should not postpone the next tick.
  const nextFrame = useRef<() => void>(() => undefined)
  useEffect(() => {
    nextFrame.current = () => {
      if (!loop && last) setPlaying(false)
      else onSeek(progressIndex(index, 1, times.length, loop))
    }
  })
  useEffect(() => {
    if (!playing || !multiple || busy || manualOnly) return
    const timer = window.setTimeout(() => nextFrame.current(), 850 / speed)
    return () => clearTimeout(timer)
  }, [playing, multiple, busy, index, loop, speed, clock, manualOnly])

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !multiple || (hidden && manualOnly)) return
      if (
        e.target instanceof Element &&
        e.target.closest(
          'button, a, input, select, textarea, summary, [role="dialog"], [role="button"], [role="slider"], [contenteditable=true]',
        )
      )
        return
      if (document.querySelector('[role="dialog"][data-state="open"]')) return
      if (e.key === ' ') toggle()
      else if (e.key === '[') advance(-1)
      else if (e.key === ']') advance(1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  const toggleLabel = playing ? 'Pause' : 'Play'
  const time = times[index]
  const selectedClock = clocks.find((c) => c.value === clock)?.label
  return (
    <footer aria-label="Playback" className="ws-timeline" hidden={hidden}>
      <div className="ws-transport">
        <Button
          size="icon"
          variant="ghost"
          title="Previous frame  ["
          aria-label="Previous frame"
          disabled={!multiple || (!loop && first)}
          onClick={() => advance(-1)}
        >
          <ChevronLeft />
        </Button>
        <Button
          size="icon"
          className="ws-play"
          disabled={!multiple || manualOnly}
          aria-label={toggleLabel}
          title={manualOnly ? 'Choose and load one forecast time at a time' : toggleLabel + ' · Space'}
          onClick={toggle}
        >
          {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </Button>
        <Button
          size="icon"
          variant="ghost"
          title="Next frame  ]"
          aria-label="Next frame"
          disabled={!multiple || (!loop && last)}
          onClick={() => advance(1)}
        >
          <ChevronRight />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          disabled={!multiple || manualOnly}
          aria-label="Loop playback"
          aria-pressed={loop}
          title="Loop playback"
          onClick={() => setLoop(!loop)}
        >
          <Repeat />
        </Button>
        <StyledSelect
          aria-label="Playback speed"
          className="ws-speed"
          value={speed}
          disabled={!multiple || manualOnly}
          onChange={(e) => setSpeed(Number(e.target.value))}
        >
          {[0.25, 0.5, 1, 2, 4].map((f) => (
            <option value={f} key={f}>
              {f}×
            </option>
          ))}
        </StyledSelect>
      </div>
      <div className="ws-clock">
        <div className="ws-clock-line">
          <button
            type="button"
            disabled={daily}
            title={daily ? 'Daily observations are indexed by UTC date' : 'Switch between local and UTC time'}
            onClick={() => setZone(zone === 'utc' ? 'local' : 'utc')}
          >
            <Clock3 aria-hidden="true" size={14} />
            {daily ? 'UTC day' : zone === 'utc' ? 'UTC' : 'Local'}
          </button>
          <div className="ws-clock-picker" title={selectedClock}>
            <span aria-hidden="true">{selectedClock}</span>
            {clocks.length > 1 && <ChevronDown size={12} aria-hidden="true" />}
            <StyledSelect
              className="ws-clock-source"
              aria-label="Timeline source"
              value={clock}
              disabled={clocks.length < 2}
              onChange={(e) => onClockChange(e.target.value)}
            >
              {clocks.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </StyledSelect>
          </div>
        </div>
        <strong
          data-testid="studio-time"
          title={
            daily
              ? 'UTC date only. Overpass time varies.'
              : time != null
                ? dateLabel(time, zone === 'utc' ? 'local' : 'utc')
                : undefined
          }
        >
          {time != null
            ? daily
              ? dateLabel(time, 'utc', 'date')
              : dateLabel(time, zone, 'date') + '  ' + dateLabel(time, zone, 'hour')
            : busy
              ? 'Loading times…'
              : 'Source time'}
        </strong>
      </div>
      {multiple ? (
        <Track daily={daily} times={times} index={index} zone={zone} onSeek={seek} />
      ) : (
        <p className="ws-no-timeline">
          {busy
            ? 'Looking up available frames…'
            : time != null
              ? 'One frame available'
              : 'Using the latest available time for each layer.'}
        </p>
      )}
      {multiple && (
        <span className="ws-counter" aria-label={'Frame ' + (index + 1) + ' of ' + times.length}>
          <b>{String(index + 1).padStart(2, '0')}</b> / {String(times.length).padStart(2, '0')}
        </span>
      )}
    </footer>
  )
}
