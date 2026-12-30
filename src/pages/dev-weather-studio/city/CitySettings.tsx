import { withBase } from '@/lib/dataUrl'
import { Activity, CloudRain, Layers, MapPin, Moon, Sun, Video, Wind } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { ExternalLink } from '@/components/ui/text-button'
import { coordinates, type WeatherPoint } from '../inspector/locations'
import { PlaceSearch } from '../inspector/PlaceSearch'
import { CITY_SITES, CITY_CAPTURED } from './sites'
import { CITY_SWAY_GAIN, CITY_S_WAVE_SPEED } from './quake'
import { rainIndex, type CityFrame } from './scenario'
import type { CityLocation, CityScenario, CitySite } from './types'

export const tabs = [
  { value: 'wind', label: 'Wind', title: 'Street wind', icon: Wind },
  { value: 'rain', label: 'Rain', title: 'Rain & ponding', icon: CloudRain },
  { value: 'quake', label: 'Quake', title: 'Building sway', icon: Activity },
  { value: 'site', label: 'Location', title: 'City location', icon: MapPin },
  { value: 'export', label: 'Export', title: 'City export', icon: Video },
] as const
export type CityTab = (typeof tabs)[number]['value']

export function SiteChoice({
  location,
  point,
  onChange,
}: {
  location: CityLocation
  point: WeatherPoint | null
  onChange: (l: CityLocation) => void
}) {
  const choose = (p: WeatherPoint) => {
    onChange({ name: p.label || coordinates(p), lng: p.lng, lat: p.lat })
  }
  return (
    <>
      <p className="font-medium text-foreground">Included in Weather Studio</p>
      {CITY_SITES.map((l) => (
        <Button
          key={l.name}
          size="sm"
          variant="outline"
          aria-pressed={l.lng === location.lng && l.lat === location.lat}
          className="w-full justify-start aria-pressed:border-primary aria-pressed:bg-accent"
          onClick={() => onChange({ ...l })}
        >
          <MapPin />
          {l.name}
        </Button>
      ))}
      <p>Captured {CITY_CAPTURED} · Individual surveys can be older.</p>
      <hr />
      <p className="font-medium text-foreground">Look up a neighbourhood</p>
      <p>Search sends place names to Open-Meteo. Choosing a point requests nearby building and terrain tiles online.</p>
      {point && (
        <Button variant="secondary" size="sm" onClick={() => choose(point)} className="max-w-full">
          <span className="truncate">Use map pin · {point.label || coordinates(point)}</span>
        </Button>
      )}
      <PlaceSearch onSelect={choose} />
      <p>Choose a downtown area with mapped buildings. Terrain and roof data vary by region.</p>
    </>
  )
}
export function siteCredit(site: CitySite) {
  return site.features.credit + ' · ' + site.terrain.credit
}
export const licence = withBase('/weather-studio/cities/README.txt')
export function SiteNotes({ site }: { site: CitySite }) {
  const { buildings, credit } = site.features
  const city = credit.includes('City of Prince George')
  const estimates = buildings.filter((b) => b.estimated).length
  return (
    <>
      <p>{coordinates(site.location)} · 1 km²</p>
      <p>
        {buildings.length.toLocaleString()} building parts.{' '}
        {city
          ? 'Heights reported by the City of Prince George.'
          : estimates.toLocaleString() + ' likely use estimates. Other map heights are unverified.'}
      </p>
      <p>
        Elevation tiles sampled at about {Math.round(site.terrain.resolution)} m. The underlying terrain survey may be
        coarser.
      </p>
      <ExternalLink href={licence}>Data sources & licences</ExternalLink>
    </>
  )
}

interface Props {
  s: CityScenario
  update: (change: Partial<CityScenario>) => void
  frame: CityFrame | null
  night: boolean
  showField: boolean
  onNight: (enabled: boolean) => void
  onField: (enabled: boolean) => void
}

export function CitySettings({ s, update, frame, night, showField, onNight, onField }: Props) {
  const rain = frame?.simulation.mode === 'rain' ? frame.simulation.frames[rainIndex(frame.time)] : null
  const meters = (n: number) => Math.round(n).toLocaleString() + ' m³'
  return (
    <>
      <SegmentedControl
        label="Lighting"
        value={night ? 'night' : 'day'}
        options={[
          { value: 'day', label: 'Day', icon: Sun },
          { value: 'night', label: 'Night', icon: Moon },
        ]}
        onChange={(v) => onNight(v === 'night')}
      />
      {s.mode === 'wind' ? (
        <>
          <NumericRangeField
            label="Background wind"
            value={s.speed}
            min={0}
            max={150}
            step={0.1}
            unit="km/h"
            onChange={(speed) => update({ speed })}
          />
          <NumericRangeField
            label="Wind from"
            value={s.direction}
            min={0}
            max={359}
            step={1}
            unit="°"
            onChange={(direction) => update({ direction })}
          />
          <p>
            Air moves around building footprints. Street gaps can speed it up. The model limits speeds to three times
            the background wind.
          </p>
        </>
      ) : s.mode === 'rain' ? (
        <>
          <NumericRangeField
            label="Rain rate"
            value={s.rain}
            min={0}
            max={250}
            step={0.1}
            unit="mm/h"
            onChange={(rain) => update({ rain })}
          />
          <NumericRangeField
            label="Surface loss"
            value={s.loss}
            min={0}
            max={100}
            step={1}
            unit="mm/h"
            onChange={(loss) => update({ loss })}
          />
          {rain && (
            <dl className="ws-city-metrics">
              {[
                ['Rainfall', meters(rain.rainfall)],
                ['Stored', meters(rain.stored)],
                ['Drained', meters(rain.outflow)],
                ['Losses', meters(rain.lost)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          <p>
            Rain runs off roofs. Open ground absorbs water at the selected loss rate. Mapped water and edges drain the
            scene. One second plays one minute at 1×.
          </p>
        </>
      ) : (
        <>
          <NumericRangeField
            label="S wave toward"
            value={s.bearing}
            min={0}
            max={359}
            step={1}
            unit="°"
            onChange={(bearing) => update({ bearing })}
          />
          <NumericRangeField
            label="Excitation"
            value={Math.round(s.strength * 100)}
            min={0}
            max={100}
            step={1}
            unit="%"
            onChange={(v) => update({ strength: v / 100 })}
          />
          <p>
            A synthetic S wave crosses the square at {CITY_S_WAVE_SPEED} m/s. Roofs move across its path. The period
            depends on height and the motion is exaggerated {CITY_SWAY_GAIN}×.
          </p>
        </>
      )}
      <ToggleRow
        icon={Layers}
        label={s.mode === 'wind' ? 'Wind speed colours' : s.mode === 'rain' ? 'Surface water depth' : 'S-wave arrival'}
        active={showField}
        tone="cyan"
        trailing={showField ? 'On' : 'Off'}
        onClick={() => onField(!showField)}
      />
      <p className="text-warning">
        {s.mode === 'wind'
          ? 'Illustrative horizontal flow. No turbulence, wakes or terrain effects.'
          : s.mode === 'rain'
            ? 'Coarse terrain and solid buildings can trap water. No sewers or flood prediction.'
            : 'Uses a simplified oscillator for each mapped part. No site response or damage prediction.'}
      </p>
    </>
  )
}
