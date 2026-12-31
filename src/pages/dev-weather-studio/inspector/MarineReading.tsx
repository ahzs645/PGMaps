import { InlineAlert, KeyValueRows } from '@/components/ui/map-panels'
import { ExternalLink } from '@/components/ui/text-button'
import { formatNumber } from '@/lib/format'
import { MILTON_GFS_CYCLE, MILTON_GFS_SOURCE, sampleMiltonWind, type MiltonWindFrame } from '../forecast/milton'
import type { WeatherPoint } from './locations'
import { compass, reading, validTime, type Units } from './measurements'

type Props = { point: WeatherPoint; frame: MiltonWindFrame; units?: Units }

export function MarineReading({ point, frame, units = 'metric' }: Props) {
  const wind = sampleMiltonWind(frame, point.lng, point.lat)
  const hasRate = wind && Number.isFinite(wind.convergence)
  return (
    <section aria-label="Milton marine wind" className="space-y-2 rounded-md border p-2 text-xs tabular-nums">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h3 className="font-semibold">Milton marine wind</h3>
        <ExternalLink href={MILTON_GFS_SOURCE}>NOAA GFS</ExternalLink>
      </div>
      <div className="text-[11px] leading-4 text-muted-foreground">
        <p>Replay · 1° grid · 10 m above the sea surface</p>
        <p>
          Run <time dateTime={new Date(MILTON_GFS_CYCLE).toISOString()}>{validTime(MILTON_GFS_CYCLE)}</time>
        </p>
        <p>
          Valid <time dateTime={new Date(frame.time).toISOString()}>{validTime(frame.time)}</time>
        </p>
      </div>
      {wind ? (
        <>
          <KeyValueRows
            rows={[
              { label: 'Wind speed', value: reading('wind', wind.speedKmh, units) },
              { label: 'Wind from', value: wind.speedKmh === 0 ? 'Calm' : compass(wind.directionFrom) },
              {
                label: 'Convergence',
                value: hasRate ? (
                  <>
                    {formatNumber(wind.convergence, { signDisplay: 'exceptZero', maximumSignificantDigits: 3 })}
                    <span aria-hidden="true"> ×10⁻⁵ s⁻¹</span>
                    <span className="sr-only"> times 0.00001 per second</span>
                  </>
                ) : (
                  'Unavailable'
                ),
              },
            ]}
          />
          <p className="text-[11px] leading-4 text-muted-foreground">
            {hasRate
              ? 'Positive values mean air flows together. Negative values mean it spreads apart.'
              : 'Convergence requires wind data at all four neighbouring ocean grid points.'}
          </p>
        </>
      ) : (
        <InlineAlert>Choose a point over water inside the archived wind grid.</InlineAlert>
      )}
    </section>
  )
}
