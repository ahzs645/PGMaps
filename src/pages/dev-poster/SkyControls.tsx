import { useEffect, useMemo, useRef } from 'react'
import { moonPhase, moonTimes, skyLightAt, solarEvents, zonedClock, zonedTime } from '@pgmaps/geo-toolkit/calculations'
import { paintMoonPhase, POSTER_WEATHER } from '@pgmaps/geo-toolkit/poster'
import { Button } from '@/components/ui/button'
import { CheckboxField } from '@/components/ui/form-field'
import { InlineAlert, KeyValueRows } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { ToolSubsection } from '@/components/ui/tool-section'
import type { ResolvedSky, SkySettings } from '@pgmaps/poster-studio/SkyPanel'
import { Dropdown, Note, Range, TextField, type Option } from './controls'

function MoonPicture({ illumination, waxing }: { illumination: number; waxing: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, 64, 64)
    paintMoonPhase(context, 32, 32, 28, illumination, waxing, { lit: '#f3ecd6', dark: '#2c3138' })
  }, [illumination, waxing])
  return <canvas ref={canvas} width={64} height={64} className="size-8 shrink-0" aria-hidden />
}

const LIGHT_LABELS = {
  day: 'daylight',
  'golden-hour': 'golden hour',
  'blue-hour': 'blue hour',
  twilight: 'twilight',
  night: 'night',
} as const

const WEATHER: Option<SkySettings['weather']>[] = [
  { id: 'off', label: 'None' },
  { id: 'auto', label: 'Usual for the season' },
  ...POSTER_WEATHER.filter((entry) => entry.id !== 'clear'),
]

const midpoint = (from: Date | null, to: Date | null) =>
  from && to ? new Date((from.getTime() + to.getTime()) / 2) : null

/** The sun and moon on a date, the light and weather painted over the map. */
export function SkyControls({
  sky,
  onSky,
  center,
  timeZone,
  approximateZone,
  resolved,
}: {
  sky: SkySettings
  onSky: (patch: Partial<SkySettings>) => void
  center: [number, number]
  timeZone: string
  approximateZone?: boolean
  resolved: ResolvedSky
}) {
  const [lng, lat] = center
  const day = useMemo(() => {
    try {
      const noon = zonedTime(sky.day, '12:00', timeZone)
      const midnight = zonedTime(sky.day, '00:00', timeZone)
      return { events: solarEvents(noon, lat, lng), moon: moonPhase(noon), moonTimes: moonTimes(midnight, lat, lng) }
    } catch {
      return null
    }
  }, [sky.day, timeZone, lat, lng])
  const clock = (date: Date | null) =>
    date ? new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' }).format(date) : '—'
  const events = day?.events
  const minutes = events ? Math.round(events.daylightMs / 60_000) : 0
  const jumps: [string, Date | null][] = events
    ? [
        ['Golden hour', midpoint(events.goldenHourEveningStart, events.sunset)],
        ['Blue hour', midpoint(events.blueHourEveningStart, events.civilDusk)],
        ['Noon', events.solarNoon],
        ['Night', events.nadir],
      ]
    : []
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <TextField label="Date" type="date" value={sky.day} onValueChange={(value) => onSky({ day: value })} />
        <TextField label="Time" type="time" value={sky.time} onValueChange={(value) => onSky({ time: value })} />
      </div>
      <Note>
        {timeZone.replace(/_/g, ' ')} time{approximateZone ? ', estimated from the longitude' : ''}.{' '}
        <TextButton onClick={() => onSky(zonedClock(new Date(), timeZone))}>Use now</TextButton>
      </Note>
      {resolved.error && <InlineAlert tone="error">{resolved.error}</InlineAlert>}
      {events && (
        <ToolSubsection title="Sun" help="Times assume a clear, level horizon.">
          {events.polar && (
            <Note>
              {events.polar === 'day'
                ? 'Polar day: the sun stays up all day.'
                : 'Polar night: the sun stays below the horizon.'}
            </Note>
          )}
          <KeyValueRows
            valueMaxWidth={null}
            rows={[
              { label: 'Sunrise', value: clock(events.sunrise) },
              { label: 'Solar noon', value: clock(events.solarNoon) },
              { label: 'Sunset', value: clock(events.sunset) },
              {
                label: 'Daylight',
                value: `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`,
              },
            ]}
          />
          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Jump to">
            {jumps.map(([label, date]) => (
              <Button
                key={label}
                type="button"
                variant="outline"
                size="xs"
                disabled={!date}
                onClick={() => date && onSky({ time: zonedClock(date, timeZone).time, light: true })}
              >
                {label}
              </Button>
            ))}
          </div>
          {resolved.sun && (
            <Note data-testid="sun-readout">
              At {sky.time}: {LIGHT_LABELS[skyLightAt(resolved.sun.altitude)]}, sun {resolved.sun.altitude.toFixed(1)}°
              high, {Math.round(resolved.sun.azimuth)}° from north.
            </Note>
          )}
        </ToolSubsection>
      )}
      {day && (
        <ToolSubsection title="Moon">
          <div className="flex items-center gap-3 text-xs">
            <MoonPicture illumination={day.moon.illumination} waxing={day.moon.waxing} />
            <div>
              <p className="font-medium">
                {day.moon.name}, {Math.round(day.moon.illumination * 100)}% lit
              </p>
              <p className="text-muted-foreground">
                Rises {clock(day.moonTimes.rise)}, sets {clock(day.moonTimes.set)}
              </p>
            </div>
          </div>
        </ToolSubsection>
      )}
      <ToolSubsection title="On the poster">
        <CheckboxField
          label="Tint for the sun at this time"
          checked={sky.light}
          onCheckedChange={(on) => onSky({ light: on === true })}
        />
        {sky.light && (
          <Range
            label="Light strength"
            unit="%"
            min={0}
            max={100}
            value={Math.round(sky.lightStrength * 100)}
            onChange={(value) => onSky({ lightStrength: value / 100 })}
          />
        )}
        <Dropdown label="Weather" value={sky.weather} options={WEATHER} onChange={(weather) => onSky({ weather })} />
        {sky.weather !== 'off' && (
          <Range
            label="Weather strength"
            unit="%"
            min={0}
            max={100}
            value={Math.round(sky.weatherStrength * 100)}
            onChange={(value) => onSky({ weatherStrength: value / 100 })}
          />
        )}
        {sky.weather === 'auto' && (
          <Note>
            {resolved.weatherReason}: {resolved.weather}. A rule from latitude and month, not a forecast.
          </Note>
        )}
      </ToolSubsection>
    </>
  )
}
