import { useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MapMarker, MarkerContent } from '@/components/ui/map'
import { MapLineLayer } from '@/components/ui/map-layers'
import { MapOverlay } from '@/components/ui/map-panels'
import { PlaybackControls } from '@/components/ui/playback-controls'
import { dayAt, dayTrack, type DayPoint, type SkiDay } from './skiDay'

/** A whole day in this long. */
const REPLAY_MS = 90_000
const TRACK_COLOR = '#0891b2'

const clock = (t: number) => new Date(t).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' })

/**
 * A recorded day over a map: its track, a marker going along it and the time. `place` puts a place on the painted trail
 * map, where one off every run and lift is nowhere. It starts at `startAt` and
 * hands the time back as it goes, so the other map carries on from there.
 */
export function SkiDayReplay({
  day,
  place,
  titleOf,
  startAt,
  onLeave,
  onClose,
}: {
  day: SkiDay
  place?: (at: [number, number]) => [number, number] | null
  titleOf: (id: string) => string
  startAt: number | null
  onLeave: (time: number) => void
  onClose: () => void
}) {
  const points = useMemo(
    () =>
      place
        ? day.points.map((point): DayPoint | null => {
            const on = place(point.at)
            return on && { t: point.t, at: on }
          })
        : day.points,
    [day, place],
  )
  const track = useMemo(() => dayTrack(day.points, points), [day, points])
  const shown = useMemo(() => points.filter((point): point is DayPoint => point !== null), [points])
  const from = day.points[0].t
  const to = day.points[day.points.length - 1].t
  const [time, setTime] = useState(startAt ?? from)
  const [playing, setPlaying] = useState(false)
  const latest = useRef(time)
  const leave = useRef(onLeave)
  useEffect(() => {
    latest.current = time
    leave.current = onLeave
  })
  useEffect(() => () => leave.current(latest.current), [])
  useEffect(() => {
    if (!playing) return
    let frame = 0
    let last = performance.now()
    let now = latest.current >= to ? from : latest.current
    const tick = (stamp: number) => {
      now = Math.min(to, now + (Math.min(200, stamp - last) / REPLAY_MS) * (to - from))
      last = stamp
      setTime(now)
      if (now >= to) setPlaying(false)
      else frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, from, to])

  const leg = day.legs.find((each) => time >= each.from && time <= each.to)
  const spot = shown.length ? dayAt(shown, time) : null
  return (
    <>
      <MapLineLayer data={track} color="#fff" width={6} opacity={0.85} interactive={false} />
      <MapLineLayer data={track} color={TRACK_COLOR} width={3} opacity={0.9} interactive={false} />
      {spot && (
        <MapMarker longitude={spot[0]} latitude={spot[1]} className="pointer-events-none">
          <MarkerContent>
            <span
              className="block size-4 rounded-full border-[3px] border-white shadow-md ring-2 ring-slate-950/60"
              style={{ backgroundColor: TRACK_COLOR }}
              role="img"
              aria-label="Where the day has got to"
            />
          </MarkerContent>
        </MapMarker>
      )}
      <MapOverlay
        position="bottom-center"
        clearChrome
        role="region"
        aria-label="Your day"
        data-testid="ski-day-replay"
        // Above the map's credits, which stay readable.
        className="mb-7 w-[26rem] max-w-[calc(100%-1.5rem)] p-3"
      >
        <div className="mb-1 flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-sm font-semibold" data-testid="ski-day-now">
            {leg ? `${leg.kind === 'lift' ? 'Riding' : 'On'} ${titleOf(leg.id)}` : 'Between runs'}
          </p>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Close the replay"
            className="-mr-1 shrink-0"
            onClick={onClose}
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>
        <PlaybackControls
          mode="continuous"
          value={time}
          min={from}
          max={to}
          step={1000}
          onValueChange={setTime}
          playing={playing}
          onPlayingChange={setPlaying}
          formatValue={clock}
          valueLabel={clock(time)}
          seekLabel="Time of day"
          label="Replay"
        />
      </MapOverlay>
    </>
  )
}
