import {
  ArrowUpDown,
  Cloud,
  CloudDrizzle,
  CloudLightning,
  CloudRain,
  CloudRainWind,
  Droplets,
  EyeOff,
  Gauge,
  Lasso,
  LocateFixed,
  MapPin,
  Snowflake,
  Thermometer,
  ThermometerSun,
  Waves,
  Wind,
  WindArrowDown,
  type LucideIcon,
} from 'lucide-react'
import { SelectField } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { CollapsibleSection, InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { formatNumber } from '@/lib/format'
import {
  ERA5_SOURCE,
  GFS_SOURCE,
  IVT_UNIT,
  supportedWindLevels,
  supportsField,
  WIND_LEVELS,
  type ForecastModel,
  type ForecastRun,
  type WindLevel,
} from '../forecast/types'
import { fieldLegend, type FieldSettings } from './scales'
import { RIVER_LIMITS } from './rivers'

interface FieldControlsProps {
  settings: FieldSettings
  onChange: (settings: FieldSettings) => void
  run: ForecastRun | null
  model?: ForecastModel
  level: WindLevel
  onLevelChange: (level: WindLevel) => void
  accumulationHours: number
  onAccumulationChange: (hours: number) => void
}

const choices: [FieldSettings['scalar'], string, LucideIcon, string][] = [
  ['wind', 'Wind', Wind, 'text-cyan-600 dark:text-cyan-300'],
  ['gust', 'Gusts', WindArrowDown, 'text-teal-600 dark:text-teal-300'],
  ['temperature', 'Temperature', Thermometer, 'text-orange-600 dark:text-orange-300'],
  ['apparent', 'Feels like', ThermometerSun, 'text-amber-600 dark:text-amber-300'],
  ['humidity', 'Humidity', Droplets, 'text-teal-600 dark:text-teal-300'],
  ['pressure', 'Pressure', Gauge, 'text-indigo-600 dark:text-indigo-300'],
  ['pressureAnomaly', 'Pressure anomaly', ArrowUpDown, 'text-sky-600 dark:text-sky-300'],
  ['ivt', 'Vapour transport', CloudRainWind, 'text-teal-600 dark:text-teal-300'],
  ['precipitation', 'Precipitation', CloudRain, 'text-sky-600 dark:text-sky-300'],
  ['rain', 'Rain', CloudDrizzle, 'text-blue-600 dark:text-blue-300'],
  ['snow', 'Snow', Snowflake, 'text-cyan-600 dark:text-cyan-100'],
  ['cloud', 'Cloud cover', Cloud, 'text-slate-600 dark:text-slate-300'],
  ['cape', 'CAPE', CloudLightning, 'text-violet-600 dark:text-violet-300'],
  ['none', 'None', EyeOff, 'text-slate-600 dark:text-slate-400'],
]

// Rounded standard-atmosphere heights. The actual height of a pressure
// surface depends on the atmospheric column and changes during the forecast.
const levels: Record<WindLevel, string> = {
  surface: 'Surface · 10 m',
  925: '925 hPa · ~760 m',
  850: '850 hPa · ~1.5 km',
  700: '700 hPa · ~3 km',
  500: '500 hPa · ~5.6 km',
  300: '300 hPa · ~9.2 km',
  250: '250 hPa · ~10.4 km',
  200: '200 hPa · ~11.8 km',
}

const selectProps = {
  contentClassName: 'flex-row items-center justify-between gap-2',
  className:
    'h-8 w-[64%] min-w-0 max-w-48 rounded-md border border-input bg-secondary px-2 text-xs text-foreground touch:h-10',
}
const rangeProps = {
  className: 'space-y-1 text-muted-foreground',
  valueClassName: 'text-foreground',
  inputClassName: 'block h-3 touch:h-6 accent-[var(--ws-accent)]',
}
const section = 'border-b-0 border-t border-border bg-transparent p-0 pt-3'

type LevelProps = Pick<FieldControlsProps, 'run' | 'level' | 'model' | 'onLevelChange'> & { sharedLevel?: boolean }

export function WindLevelControl({ run, level, model = run?.model, onLevelChange, sharedLevel = false }: LevelProps) {
  const native = model === 'gfs_native'
  const allowedLevels = supportedWindLevels(run, model)
  if (!allowedLevels.length) return <InlineAlert>Wind data is unavailable for this model and area.</InlineAlert>
  return (
    <>
      <SelectField
        label={sharedLevel ? 'Forecast level' : 'Wind level'}
        {...selectProps}
        value={level}
        onChange={(e) => onLevelChange(WIND_LEVELS.find((v) => String(v) === e.target.value) ?? 'surface')}
      >
        {WIND_LEVELS.map((v) => (
          <option key={v} value={v} disabled={!allowedLevels.includes(v)}>
            {sharedLevel && v === 'surface' ? 'Surface · 2 m' : levels[v]}
          </option>
        ))}
      </SelectField>
      {native && (
        <p className="text-[11px] leading-4 text-muted-foreground">
          {sharedLevel && 'Surface temperature and humidity use 2 m. Surface wind uses 10 m. '}
          Each new wind level downloads about 9–11 MB.
        </p>
      )}
      {!allowedLevels.includes(level) && (
        <InlineAlert tone="warning">Choose an available wind level for this model.</InlineAlert>
      )}
    </>
  )
}

export function FieldControls({
  settings,
  onChange,
  run,
  model = run?.model,
  level,
  onLevelChange,
  accumulationHours,
  onAccumulationChange,
}: FieldControlsProps) {
  const update = (patch: Partial<FieldSettings>) => onChange({ ...settings, ...patch })
  const { scalar, wind } = settings
  const native = model === 'gfs_native'
  const interior = model === 'hrdps_replay'
  const sharedLevel =
    (native && (scalar === 'temperature' || scalar === 'humidity')) || (interior && scalar === 'humidity')
  const sum = scalar === 'precipitation' || scalar === 'rain' || scalar === 'snow'
  const step = run?.stepHours ?? 1
  const windowHours = Math.max(1, Math.round(accumulationHours / step)) * step
  const noPressure = !!run && !run.availableFields.includes('pressure')
  const noWind = !supportedWindLevels(run, model).length
  return (
    <div className="space-y-3 text-xs">
      <SidebarSection
        title="Weather field"
        headingLevel={3}
        className={section}
        actions={
          <>
            <TextButton
              tone={settings.extremes && scalar !== 'none' ? 'primary' : 'muted'}
              aria-pressed={!!settings.extremes && scalar !== 'none'}
              disabled={scalar === 'none'}
              title="Label the highest visible forecast sample and selected minima"
              onClick={() => update({ extremes: !settings.extremes })}
            >
              <MapPin size={13} aria-hidden="true" /> Extremes
            </TextButton>
            <InfoTip label="About weather fields">
              Select Extremes to mark the highest visible grid sample. Temperature, humidity and pressure also show the
              lowest. Ties favour the point nearest the map centre. Uniform fields have no markers. CAPE measures
              potential energy for thunderstorms.
            </InfoTip>
          </>
        }
      >
        <div role="group" aria-label="Weather field" className="grid grid-cols-2 gap-1.5">
          {choices.map(([field, label, Icon, tone]) => {
            const detail = field === 'pressureAnomaly' ? 'ERA5 · 1990–2019' : field === 'ivt' ? 'IVT · GFS' : null
            if (detail && model !== 'replay') return null
            const disabled = field !== 'none' && !supportsField(run, field, model)
            const active = field === scalar
            return (
              <ToggleRow
                key={field}
                active={active}
                label={label}
                title={
                  disabled
                    ? `${label} unavailable for this model`
                    : (fieldLegend(field)?.label ?? 'Hide coloured field')
                }
                tone="cyan"
                leading={<Icon className={`size-4 ${active ? 'text-[var(--ws-accent)]' : tone}`} aria-hidden="true" />}
                trailing={detail && <span className="text-[11px]">{detail}</span>}
                className={detail ? 'col-span-2 px-2 py-1.5' : 'gap-2 px-2 py-1.5'}
                activeClassName="border-[var(--ws-accent)]"
                disabled={disabled}
                onClick={() => update({ scalar: field })}
              />
            )
          })}
        </div>
        {native && (
          <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
            GFS temperature and humidity follow the selected level. Each new field adds about 2.5 MB.
          </p>
        )}
        {interior && (
          <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
            Wind and humidity follow the selected level (10 m and 2 m at the surface). Temperature stays at 2 m.
            Pressure levels below ground stay blank.
          </p>
        )}
        {scalar !== 'none' && (
          <div className="mt-3 space-y-2.5">
            {!supportsField(run, scalar, model) && (
              <InlineAlert tone="warning">Choose a field available for this model.</InlineAlert>
            )}
            {scalar === 'pressureAnomaly' && supportsField(run, scalar, model) && (
              <div className="space-y-1.5 text-[11px] leading-4 text-muted-foreground">
                <p>
                  Blue shows sea-level pressure below the 1990–2019 ERA5 mean. Orange shows higher pressure. Isobars
                  show absolute forecast pressure.
                </p>
                <CollapsibleSection
                  label="ERA5 source and method"
                  className="rounded-md border bg-transparent"
                  contentClassName="space-y-2 px-3 pb-3"
                >
                  <p>
                    We subtract the smoothed{' '}
                    <ExternalLink href={ERA5_SOURCE} className="text-[11px]">
                      Google WeatherBench 2 mean
                    </ExternalLink>{' '}
                    for the same day of year and UTC hour from the GFS forecast. We interpolate the 1.5° mean between
                    grid points and six-hour times.
                  </p>
                  <p>
                    Contains modified Copernicus Climate Change Service information 2024. Neither the European
                    Commission nor ECMWF is responsible for any use of the Copernicus information or data it contains.
                  </p>
                </CollapsibleSection>
              </div>
            )}
            {scalar === 'ivt' && supportsField(run, scalar, model) && (
              <div className="space-y-1.5 text-[11px] leading-4 text-muted-foreground">
                <p>
                  Integrated water vapour transport (IVT) measures how much moisture winds carry horizontally. Look for
                  long, narrow bands ahead of cold fronts.
                </p>
                <ToggleRow
                  label="Atmospheric river candidates"
                  icon={Lasso}
                  tone="cyan"
                  active={!!settings.rivers}
                  onClick={() => update({ rivers: !settings.rivers })}
                />
                {settings.rivers && (
                  <p>
                    “AR candidate” marks an experimental estimate. Dashed outlines touch missing data or the edge of the
                    forecast grid.
                  </p>
                )}
                <CollapsibleSection
                  label="IVT and candidate criteria"
                  className="rounded-md border bg-transparent"
                  contentClassName="space-y-2 px-3 pb-3"
                >
                  <p>
                    PGMaps outlines connected samples at or above {RIVER_LIMITS.threshold} {IVT_UNIT} when they span
                    more than {formatNumber(RIVER_LIMITS.minimumSpan)} km. The ratio of lengthwise to crosswise spread
                    must exceed {RIVER_LIMITS.minimumAspect}. This estimate omits flow alignment and duration. It
                    carries no official classification.
                  </p>
                  <p>
                    We combine specific humidity and horizontal winds from the{' '}
                    <ExternalLink href={GFS_SOURCE} className="text-[11px]">
                      NOAA GFS forecast
                    </ExternalLink>{' '}
                    between 300 and 1000 hPa, stopping at the ground. IVT shows the magnitude of the combined flow.
                    Changing the wind level only affects the wind overlay. Switch to Rain for estimated rainfall.
                  </p>
                </CollapsibleSection>
              </div>
            )}
            {sum && (
              <>
                <SelectField
                  label="Accumulation"
                  {...selectProps}
                  value={windowHours}
                  onChange={(e) => onAccumulationChange(Number(e.target.value))}
                >
                  {[1, 3, 6, 12, 24, 48, 72]
                    .filter((hours) => hours % step === 0)
                    .map((hours) => (
                      <option key={hours} value={hours}>
                        Past {hours} {hours === 1 ? 'hour' : 'hours'}
                      </option>
                    ))}
                </SelectField>
                <p className="text-[11px] leading-4 text-muted-foreground">
                  Totals end at the selected time. Incomplete windows stay blank.
                  {run?.model === 'replay' &&
                    scalar !== 'precipitation' &&
                    ' Rain and snow are estimates from total precipitation.'}
                  {scalar === 'rain' &&
                    run?.model !== 'replay' &&
                    run?.availableFields.includes('rain') &&
                    ' Open-Meteo’s Rain layer excludes showers. Choose Precipitation for rain, showers and snow.'}
                </p>
              </>
            )}
            <NumericRangeField
              {...rangeProps}
              label="Field opacity"
              value={Math.round(settings.opacity * 100)}
              display={Math.round(settings.opacity * 100) + '%'}
              onChange={(value) => update({ opacity: value / 100 })}
            />
          </div>
        )}
      </SidebarSection>
      <SidebarSection
        title="Wind overlay"
        headingLevel={3}
        className={section}
        actions={
          <InfoTip label="About wind direction and height">
            Particles and arrows move downwind. Barbs point upwind and show knots with half feathers for 5, full
            feathers for 10 and flags for 50. Animation speed is illustrative. Pressure heights are approximate. Gusts
            stay at the surface.
          </InfoTip>
        }
      >
        <div className="space-y-2.5">
          <SegmentedControl<FieldSettings['wind']>
            label="Wind overlay"
            value={wind}
            size="sm"
            variant="solid"
            options={[
              { value: 'off', label: 'Off' },
              { value: 'particles', label: 'Particles', disabled: noWind },
              { value: 'arrows', label: 'Arrows', disabled: noWind },
              { value: 'barbs', label: 'Barbs', disabled: noWind },
            ]}
            onChange={(next) => update({ wind: next })}
          />
          {(noWind || wind !== 'off' || scalar === 'wind' || sharedLevel) && (
            <WindLevelControl
              run={run}
              level={level}
              model={model}
              onLevelChange={onLevelChange}
              sharedLevel={sharedLevel}
            />
          )}
          {!noWind && wind !== 'off' && (
            <div className="flex gap-4 [&>*]:min-w-0 [&>*]:flex-1">
              <NumericRangeField
                {...rangeProps}
                label="Density"
                min={0.25}
                max={3}
                step={0.25}
                value={settings.density}
                display={settings.density + '×'}
                onChange={(density) => update({ density })}
              />
              {wind === 'particles' && (
                <NumericRangeField
                  {...rangeProps}
                  label="Flow speed"
                  min={0.25}
                  max={3}
                  step={0.25}
                  value={settings.speed}
                  display={settings.speed + '×'}
                  onChange={(speed) => update({ speed })}
                />
              )}
            </div>
          )}
        </div>
      </SidebarSection>
      <SidebarSection
        title="Sea-level pressure"
        headingLevel={3}
        className={section}
        actions={
          <InfoTip label="About pressure contours">
            Isobars connect equal pressures. H and L mark local highs and lows enclosed by at least a 2 hPa change. Some
            labels are hidden in crowded areas.
          </InfoTip>
        }
      >
        <div className="grid grid-cols-2 gap-1.5">
          <ToggleRow
            label="Isobars"
            icon={Waves}
            tone="cyan"
            active={settings.isobars}
            disabled={noPressure}
            onClick={() => update({ isobars: !settings.isobars })}
          />
          <ToggleRow
            label="Centres"
            icon={LocateFixed}
            tone="cyan"
            active={settings.centers}
            disabled={noPressure}
            onClick={() => update({ centers: !settings.centers })}
          />
        </div>
        {noPressure ? (
          <InlineAlert>Pressure is unavailable for this model and area.</InlineAlert>
        ) : (
          settings.isobars && (
            <SegmentedControl
              label="Isobar interval"
              className="mt-2"
              size="sm"
              value={String(settings.interval)}
              options={[2, 4, 8].map((interval) => ({ value: String(interval), label: `${interval} hPa` }))}
              onChange={(value) => update({ interval: Number(value) })}
            />
          )
        )}
      </SidebarSection>
    </div>
  )
}
