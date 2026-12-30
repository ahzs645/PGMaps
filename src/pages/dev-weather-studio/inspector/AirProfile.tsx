import { useState } from 'react'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { CollapsibleSection } from '@/components/ui/map-panels'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { formatNumber } from '@/lib/format'
import type { ForecastAtmosphere, ForecastRun, WindLevel } from '../forecast/types'
import { airProfile } from './profileSample'
import type { WeatherPoint } from './locations'
import { compass, levelLabel, reading, validTime, type Units } from './measurements'

interface Props {
  run: ForecastRun
  atmosphere?: ForecastAtmosphere
  point: WeatherPoint
  index: number
  selected: WindLevel
  units: Units
  onChange?: (level: WindLevel) => void
}

function terrainLabel(metres: number, units: Units) {
  if (!Number.isFinite(metres)) return '—'
  return units === 'metric'
    ? formatNumber(Math.round(metres)) + ' m ASL'
    : formatNumber(Math.round(metres / 0.3048)) + ' ft ASL'
}

function BarCell({ value, maximum, label, color }: { value: number; maximum: number; label: string; color: string }) {
  return (
    <td className="relative">
      {Number.isFinite(value) && (
        <span
          aria-hidden="true"
          className="absolute inset-y-0.5 left-0 rounded-sm opacity-20"
          style={{ width: Math.min(100, (100 * value) / maximum) + '%', background: color }}
        />
      )}
      <span className="relative">{label}</span>
    </td>
  )
}

/** Ordered discrete bars avoid implying a continuous sounding, especially across terrain gaps. */
export function AirProfile({ run, atmosphere, point, index, selected, units, onChange }: Props) {
  const [open, setOpen] = useState(true)
  const gfs = run.model === 'gfs_native'
  const profile = (open || gfs) && airProfile(run, point, index, atmosphere)
  if (gfs && !profile) return null
  const speed = (wind: number) => reading('wind', wind, units)
  const mapLevel = selected === 'surface' ? 'Surface' : levelLabel(selected)
  // Common scale across the archive, expanding for stronger winds on the live grid.
  const max = profile
    ? Math.max(250, ...profile.rows.map(({ wind }) => (Number.isFinite(wind) ? Math.ceil(wind / 50) * 50 : 0)))
    : 250
  return (
    <CollapsibleSection
      label="Air profile"
      summary={gfs ? 'Map · ' + mapLevel : mapLevel}
      open={open}
      onOpenChange={setOpen}
      className="rounded-md border bg-transparent"
      contentClassName="space-y-2 px-2 pb-3 text-[11px] leading-4"
    >
      {profile ? (
        <>
          {gfs && (
            <p className="text-muted-foreground">
              <ExternalLink href={profile.sourceUrl}>{profile.provider}</ExternalLink>
              <br />
              Model run {validTime(profile.issuedAt)}
            </p>
          )}
          <p className="text-muted-foreground">
            {gfs && 'Valid '}
            {validTime(profile.time)} · Surface pressure {reading('pressure', profile.surfacePressure, units)} · Model
            terrain {terrainLabel(profile.terrain, units)}
          </p>
          <div className="overflow-x-auto">
            <EngineeringTable className="[&_td]:px-1">
              <caption className="sr-only">
                Relative humidity and wind by sampled {gfs ? 'GFS' : 'HRDPS'} model level
              </caption>
              <thead>
                <tr>
                  <ColumnHeader label="Level" unit="hPa" className="px-1 text-left" />
                  <ColumnHeader label="Height" unit="gpm" className="px-1" />
                  <ColumnHeader label="RH" unit="0–100%" className="px-1" />
                  <ColumnHeader label="Wind" unit={'0–' + speed(max)} className="px-1" />
                  <ColumnHeader label="From" className="px-1" />
                </tr>
              </thead>
              <tbody>
                {profile.rows.map(({ level, mapLevel, height, humidity, wind, direction }) => {
                  const label = level === 'surface' ? 'Surface' : String(level)
                  const available = Number.isFinite(humidity) || Number.isFinite(wind)
                  return (
                    <tr key={level} className={selected === level ? 'bg-primary/10' : undefined}>
                      <th scope="row" className="h-6 px-1 text-left font-medium">
                        {mapLevel != null && onChange && available ? (
                          <TextButton
                            tone="accent"
                            className="w-full justify-start text-[11px] underline underline-offset-2 touch:min-h-9"
                            aria-label={
                              'Use ' + (mapLevel === 'surface' ? 'surface' : levelLabel(mapLevel)) + ' on the map'
                            }
                            aria-pressed={selected === level}
                            onClick={() => onChange(mapLevel)}
                          >
                            {label}
                          </TextButton>
                        ) : gfs && selected === level ? (
                          <span className="font-semibold text-primary" aria-current="true">
                            <span aria-hidden="true">▸ </span>
                            {label}
                            <span className="sr-only">, map level</span>
                          </span>
                        ) : (
                          label
                        )}
                      </th>
                      <td>{Number.isFinite(height) ? formatNumber(Math.round(height)) : '—'}</td>
                      <BarCell
                        value={humidity}
                        maximum={100}
                        label={reading('humidity', humidity, units)}
                        color="var(--ws-accent)"
                      />
                      <BarCell value={wind} maximum={max} label={speed(wind)} color="var(--ws-amber)" />
                      <td>{wind === 0 ? 'Calm' : compass(direction)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </EngineeringTable>
          </div>
          <p className="text-muted-foreground">
            {gfs && (
              <>
                This profile covers one forecast time.{' '}
                {profile.rows.some((row) => row.level === selected)
                  ? 'The arrow marks the map level. '
                  : 'The map level is outside this profile. '}
              </>
            )}
            {onChange && 'Underlined levels change the map. '}Each row shows one model level. Heights are geopotential
            metres. At the surface, relative humidity (RH) is at 2 m and wind at 10 m. Dashes mark missing or
            below-ground values.
          </p>
        </>
      ) : (
        <p>No model profile for this point and time.</p>
      )}
    </CollapsibleSection>
  )
}
