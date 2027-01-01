import { useEffect, useMemo, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { solarDay, type SolarDay, type SolarSample } from '@pgmaps/geo-toolkit/planning'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { TextButton } from '@/components/ui/text-button'
import { MIN_ELEVATION } from './shadows'

const dates = [
  ['03-20', 'March 20'],
  ['06-21', 'June 21'],
  ['12-21', 'Dec 21'],
]
export const clockTime = (minutes: number) => new Date(minutes * 60000).toISOString().slice(11, 16)
export const duration = (minutes: number) => `${Math.floor(minutes / 60)} h ${minutes % 60} min`

// North is up, and the zenith is the centre of the horizon circle.
function project(point: SolarSample) {
  const radians = (point.azimuth * Math.PI) / 180
  const radius = ((90 - point.altitude) * 2) / 3
  return { x: radius * Math.sin(radians), y: -radius * Math.cos(radians) }
}

function trace(day: SolarDay) {
  return day.samples
    .map((point, i) => {
      if (point.altitude < 0) return ''
      const { x, y } = project(point)
      return `${i > 0 && day.samples[i - 1].altitude >= 0 ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`
    })
    .join(' ')
}

interface PathProps {
  day: SolarDay
  selected: SolarSample
  date: string
  zone: string
  lng: number
  lat: number
  loading: boolean
  onDate: (date: string) => void
  onSelect: (sample: SolarSample) => void
}

export function SunPath({ day, selected, date, zone, lng, lat, loading, onDate, onSelect }: PathProps) {
  const [playing, setPlaying] = useState(false)
  const year = date.slice(0, 4)
  const seasons = useMemo(
    () =>
      dates.map(([when]) => {
        const reference = solarDay(`${year}-${when}`, zone, { lng, lat })
        return reference && trace(reference)
      }),
    [year, zone, lng, lat],
  )
  const path = useMemo(() => trace(day), [day])
  const { x, y } = project(selected)
  const start = day.samples.find((s) => s.altitude >= MIN_ELEVATION)
  const index = day.samples.indexOf(selected)
  const repeated = day.samples.some((s) => s !== selected && s.wallMinutes === selected.wallMinutes)
  const label =
    clockTime(selected.wallMinutes) + (repeated ? ` (${new Date(selected.utcMs).toISOString().slice(11, 16)} UTC)` : '')
  // Let each projection settle before advancing. A slow site should not be
  // cancelled and restarted indefinitely by a fixed-rate timer.
  useEffect(() => {
    if (!playing || loading) return
    const timeout = setTimeout(() => {
      const next = day.samples.find((point, i) => i >= index + 6 && point.altitude >= MIN_ELEVATION)
      if (next) onSelect(next)
      else setPlaying(false)
    }, 650)
    return () => clearTimeout(timeout)
  }, [playing, loading, day, index, onSelect])
  const jump = (sample: SolarSample) => {
    setPlaying(false)
    onSelect(sample)
  }
  return (
    <>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {dates.map(([when, text]) => (
          <TextButton
            key={when}
            onClick={() => {
              setPlaying(false)
              onDate(`${year}-${when}`)
            }}
          >
            {text}
          </TextButton>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2">
        <svg
          viewBox="-76 -76 152 152"
          role="img"
          aria-label={`Sun path. ${label}, azimuth ${selected.azimuth.toFixed(1)}°, elevation ${selected.altitude.toFixed(1)}°`}
          className="size-36 max-w-full"
        >
          <g stroke="currentColor" fill="none" opacity=".35">
            <circle r="60" />
            <circle r="30" strokeDasharray="2 3" />
            <path d="M-60 0H60 M0 -60V60" />
            {seasons.map((d, i) => d && <path key={dates[i][0]} d={d} strokeDasharray="3 3" />)}
          </g>
          <g textAnchor="middle" fontSize="11" fill="currentColor">
            <text y="-64">N</text>
            <text y="72">S</text>
            <text x="68" y="4">
              E
            </text>
            <text x="-68" y="4">
              W
            </text>
          </g>
          <path
            d={path}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            className="text-amber-600 dark:text-amber-400"
          />
          {selected.altitude >= 0 && (
            <circle cx={x} cy={y} r="5" stroke="currentColor" strokeWidth="1.5" className="fill-amber-400" />
          )}
        </svg>
        <div className="min-w-24 flex-1 tabular-nums">
          <p className="font-medium">Daylight</p>
          <p>{duration(day.daylightMinutes)}</p>
          <p>Rise {day.rise ? clockTime(day.rise.wallMinutes) : '—'}</p>
          <p>Set {day.set ? clockTime(day.set.wallMinutes) : '—'}</p>
          <TextButton disabled={day.peak.altitude <= 0} onClick={() => jump(day.peak)}>
            Solar noon {clockTime(day.peak.wallMinutes)}
          </TextButton>
        </div>
        <p className="text-muted-foreground">
          Dashed paths show the three preset dates. Rise and set use the geometric horizon without refraction.
        </p>
      </div>
      <NumericRangeField
        label="Time of day"
        min={0}
        max={(day.samples.length - 1) * 5}
        step={5}
        value={index * 5}
        display={label}
        onChange={(v) => jump(day.samples[v / 5])}
      />
      <div className="flex flex-wrap items-center justify-between gap-1">
        <TextButton
          disabled={!start}
          onClick={() => {
            if (!playing && start) onSelect(start)
            setPlaying(!playing)
          }}
        >
          {playing ? <Pause aria-hidden className="size-3.5" /> : <Play aria-hidden className="size-3.5" />}
          {playing ? 'Pause daylight' : 'Play daylight'}
        </TextButton>
        <span className="text-muted-foreground">30 min steps from {MIN_ELEVATION}°</span>
      </div>
      <p className="tabular-nums">
        Azimuth {selected.azimuth.toFixed(1)}° · Elevation {selected.altitude.toFixed(1)}°
      </p>
    </>
  )
}
