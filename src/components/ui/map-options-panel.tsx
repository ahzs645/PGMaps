import { useId, useState, type ReactNode } from 'react'

import { CheckboxField } from '@/components/ui/form-field'
import { setMapCoordinateFormat, useMapCoordinateFormat } from '@/components/ui/map-coordinate-format'
import { FilterChipGroup } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { COORDINATE_FORMAT_LABELS, COORDINATE_FORMATS, type CoordinateFormat } from '@/lib/geo/coordinateFormat'
import {
  ASPECT_SECTORS,
  formatElevation,
  MINUTES_PER_DAY,
  terrainKindUses,
  TERRAIN_ANALYSIS_KINDS,
  type AspectSector,
  type BearingReference,
  type MapOptions,
  type TerrainAnalysisKind,
  type UnitSystem,
} from '@/lib/mapOptions/mapOptions'
import { TEMPERATURE_DISPLAY_LABELS, TEMPERATURE_DISPLAYS, type TemperatureDisplay } from '@/lib/weather/forecastUnits'
import { cn } from '@/lib/utils'

export type MapOptionsSection = 'units' | 'bearing' | 'contours' | 'terrain' | 'weather'

/**
 * The groups shown when a page names none. _Weather_ (air or feels-like temperature) is left out: a page
 * that shows temperatures asks for it, so a map without weather never offers it.
 */
export const MAP_OPTIONS_SECTIONS: readonly MapOptionsSection[] = ['units', 'bearing', 'contours', 'terrain']

/** The general names of the terrain kinds; a page renames one through `labels`. */
export const TERRAIN_KIND_LABELS: Readonly<Record<TerrainAnalysisKind, string>> = {
  slope: 'Slope angle',
  aspect: 'Slope aspect',
  elevation: 'Elevation band',
  flat: 'Flat ground',
  custom: 'Custom filter',
  shade: 'Sun and shade',
}

const UNIT_OPTIONS = [
  { value: 'metric', label: 'Metric' },
  { value: 'imperial', label: 'Imperial' },
] as const satisfies ReadonlyArray<{ value: UnitSystem; label: string }>

const COORDINATE_OPTIONS = COORDINATE_FORMATS.map((format) => ({
  value: format,
  label: format.toUpperCase(),
  title: COORDINATE_FORMAT_LABELS[format],
}))

const BEARING_OPTIONS = [
  { value: 'true', label: 'True north' },
  { value: 'magnetic', label: 'Magnetic' },
] as const satisfies ReadonlyArray<{ value: BearingReference; label: string }>

const TEMPERATURE_OPTIONS = TEMPERATURE_DISPLAYS.map((value) => ({
  value,
  label: TEMPERATURE_DISPLAY_LABELS[value],
})) satisfies ReadonlyArray<{ value: TemperatureDisplay; label: string }>

const OFF = 'off'
/** Elevation sliders run to at least this, in metres, or past the band when it is higher. */
const ELEVATION_SLIDER_TOP = 4000
const ELEVATION_STEP = 50
const TIME_STEP_MINUTES = 15

const minuteOfDay = (date: Date) => date.getHours() * 60 + date.getMinutes()
/** The slider's step nearest `minutes`, kept within the day. */
const nearestStep = (minutes: number) =>
  Math.min(MINUTES_PER_DAY - TIME_STEP_MINUTES, Math.round(minutes / TIME_STEP_MINUTES) * TIME_STEP_MINUTES)
const clockText = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

export interface MapOptionsPanelProps {
  options: MapOptions
  /** Called with the fields that change. */
  onChange: (patch: Partial<MapOptions>) => void
  /** Which groups to show, in this order (default `MAP_OPTIONS_SECTIONS`: all but _Weather_). */
  sections?: readonly MapOptionsSection[]
  /** The terrain kinds offered, in this order (default all). */
  terrainKinds?: readonly TerrainAnalysisKind[]
  /** A page's own names for kinds, over `TERRAIN_KIND_LABELS`. */
  labels?: Partial<Record<TerrainAnalysisKind, string>>
  className?: string
}

/**
 * A map's options, for the Layers control's `children` (`MapLayersControl`) or a sidebar: units
 * and coordinate format, the bearing reference, contours, and the terrain analysis with only the
 * inputs its kind reads. It holds nothing: the page keeps the options (`useMapOptions`) and
 * applies them, and the coordinate format is the app-wide one every map's status bar prints
 * (`map-coordinate-format.ts`), set here directly. Every control is in flow, never a portalled dropdown, because the Layers panel
 * closes on a press or a pointer outside itself (`docs/map-options.md`).
 */
export function MapOptionsPanel({
  options,
  onChange,
  sections = MAP_OPTIONS_SECTIONS,
  terrainKinds = TERRAIN_ANALYSIS_KINDS,
  labels,
  className,
}: MapOptionsPanelProps) {
  return (
    <div className={cn('min-w-0 space-y-3 text-xs', className)} data-map-options-panel="">
      {sections.map((section) => {
        switch (section) {
          case 'units':
            return <UnitsSection key={section} options={options} onChange={onChange} />
          case 'bearing':
            return (
              <Group key={section} title="Bearings">
                <SegmentedControl
                  label="Bearing reference"
                  size="sm"
                  value={options.bearingReference}
                  options={BEARING_OPTIONS}
                  onChange={(bearingReference) => onChange({ bearingReference })}
                />
              </Group>
            )
          case 'contours':
            return (
              <CheckboxField
                key={section}
                label="Contour lines"
                checked={options.contours}
                onCheckedChange={(contours) => onChange({ contours })}
              />
            )
          case 'weather':
            return (
              <Group key={section} title="Weather">
                <SegmentedControl
                  label="Temperature shown"
                  size="sm"
                  value={options.temperatureDisplay}
                  options={TEMPERATURE_OPTIONS}
                  onChange={(temperatureDisplay) => onChange({ temperatureDisplay })}
                />
              </Group>
            )
          case 'terrain':
            return (
              <TerrainSection
                key={section}
                options={options}
                onChange={onChange}
                kinds={terrainKinds}
                labels={labels}
              />
            )
        }
      })}
    </div>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className="min-w-0 space-y-1.5">
      <div id={id} className="font-semibold uppercase tracking-wide text-foreground">
        {title}
      </div>
      {children}
    </div>
  )
}

/** A caption over a control, and the control's accessible group. */
function Labelled({ label, children }: { label: string; children: ReactNode }) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className="min-w-0 space-y-1">
      <div id={id} className="text-muted-foreground">
        {label}
      </div>
      {children}
    </div>
  )
}

function UnitsSection({ options, onChange }: Pick<MapOptionsPanelProps, 'options' | 'onChange'>) {
  // Every map shares one coordinate format, the status bar's: this reads and sets that, not a copy.
  const coordinateFormat = useMapCoordinateFormat()
  return (
    <Group title="Units">
      <SegmentedControl
        label="Unit system"
        size="sm"
        value={options.units}
        options={UNIT_OPTIONS}
        onChange={(units) => onChange({ units })}
      />
      <SegmentedControl<CoordinateFormat>
        label="Coordinate format"
        size="sm"
        value={coordinateFormat}
        options={COORDINATE_OPTIONS}
        onChange={setMapCoordinateFormat}
      />
    </Group>
  )
}

function TerrainSection({
  options,
  onChange,
  kinds,
  labels,
}: Pick<MapOptionsPanelProps, 'options' | 'onChange' | 'labels'> & { kinds: readonly TerrainAnalysisKind[] }) {
  const kind = options.terrainAnalysis
  const uses = terrainKindUses(kind)
  // A kind the page no longer offers stays visible while it is chosen, so it can be switched off.
  const shown = kind && !kinds.includes(kind) ? [...kinds, kind] : kinds
  const items = [
    { value: OFF, label: 'Off' },
    ...shown.map((value) => ({ value, label: labels?.[value] ?? TERRAIN_KIND_LABELS[value] })),
  ]
  return (
    <Group title="Terrain">
      <div role="group" aria-label="Terrain analysis">
        <FilterChipGroup<string>
          items={items}
          selectedValues={[kind ?? OFF]}
          showDot={false}
          variant="filled"
          onToggle={(value) =>
            onChange({ terrainAnalysis: value === OFF || value === kind ? null : (value as TerrainAnalysisKind) })
          }
        />
      </div>
      {kind && (
        <>
          <NumericRangeField
            label="Opacity"
            aria-label="Terrain opacity"
            min={0}
            max={100}
            step={5}
            value={Math.round(options.terrainOpacity * 100)}
            display={`${Math.round(options.terrainOpacity * 100)}%`}
            onChange={(value) => onChange({ terrainOpacity: value / 100 })}
            className="space-y-1"
            headerClassName="text-muted-foreground"
          />
          {uses.elevation && <ElevationBand options={options} onChange={onChange} />}
          {uses.slope && <SlopeRange options={options} onChange={onChange} />}
          {uses.aspects && <Aspects options={options} onChange={onChange} />}
          {uses.time && <ShadeTime options={options} onChange={onChange} />}
        </>
      )}
    </Group>
  )
}

function RangePair({
  label,
  low,
  high,
  min,
  max,
  step,
  format,
  names,
  onLow,
  onHigh,
}: {
  label: string
  low: number
  high: number
  min: number
  max: number
  step: number
  format: (value: number) => string
  names: [string, string]
  onLow: (value: number) => void
  onHigh: (value: number) => void
}) {
  const field = (which: 'From' | 'To', value: number, name: string, change: (value: number) => void) => (
    <NumericRangeField
      label={which}
      aria-label={name}
      min={min}
      max={max}
      step={step}
      value={value}
      display={format(value)}
      onChange={change}
      className="space-y-0.5"
      headerClassName="text-muted-foreground"
    />
  )
  return (
    <Labelled label={label}>
      {field('From', low, names[0], onLow)}
      {field('To', high, names[1], onHigh)}
    </Labelled>
  )
}

function ElevationBand({ options, onChange }: Pick<MapOptionsPanelProps, 'options' | 'onChange'>) {
  const top = Math.max(ELEVATION_SLIDER_TOP, Math.ceil(options.maxElevation / ELEVATION_STEP) * ELEVATION_STEP)
  const bottom = Math.min(0, Math.floor(options.minElevation / ELEVATION_STEP) * ELEVATION_STEP)
  return (
    <RangePair
      label="Elevation"
      low={options.minElevation}
      high={options.maxElevation}
      min={bottom}
      max={top}
      step={ELEVATION_STEP}
      format={(value) => formatElevation(value, options.units)}
      names={['Lowest elevation', 'Highest elevation']}
      // A thumb stops at the other rather than passing it.
      onLow={(value) => onChange({ minElevation: Math.min(value, options.maxElevation) })}
      onHigh={(value) => onChange({ maxElevation: Math.max(value, options.minElevation) })}
    />
  )
}

function SlopeRange({ options, onChange }: Pick<MapOptionsPanelProps, 'options' | 'onChange'>) {
  return (
    <RangePair
      label="Slope"
      low={options.minSlope}
      high={options.maxSlope}
      min={0}
      max={90}
      step={1}
      format={(value) => `${value}°`}
      names={['Gentlest slope', 'Steepest slope']}
      onLow={(value) => onChange({ minSlope: Math.min(value, options.maxSlope) })}
      onHigh={(value) => onChange({ maxSlope: Math.max(value, options.minSlope) })}
    />
  )
}

function Aspects({ options, onChange }: Pick<MapOptionsPanelProps, 'options' | 'onChange'>) {
  const toggle = (sector: AspectSector) =>
    onChange({
      aspects: options.aspects.includes(sector)
        ? options.aspects.filter((chosen) => chosen !== sector)
        : [...options.aspects, sector],
    })
  return (
    <Labelled label="Aspects">
      <FilterChipGroup
        items={ASPECT_SECTORS.map((sector) => ({ value: sector, label: sector, title: `Facing ${sector}` }))}
        selectedValues={options.aspects}
        onToggle={toggle}
        showDot={false}
        variant="filled"
        className="gap-1"
      />
    </Labelled>
  )
}

function ShadeTime({ options, onChange }: Pick<MapOptionsPanelProps, 'options' | 'onChange'>) {
  // Where the slider stands while the shading follows the present: the time the panel opened.
  const [openedAt] = useState(() => minuteOfDay(new Date()))
  const following = options.shadeMinutes === null
  const minutes = options.shadeMinutes ?? openedAt
  return (
    <Labelled label="Sun position">
      <CheckboxField
        label="Now"
        checked={following}
        onCheckedChange={(now) => onChange({ shadeMinutes: now ? null : nearestStep(minuteOfDay(new Date())) })}
      />
      <NumericRangeField
        label="Time of day"
        min={0}
        max={MINUTES_PER_DAY - TIME_STEP_MINUTES}
        step={TIME_STEP_MINUTES}
        value={minutes}
        display={following ? 'Now' : clockText(minutes)}
        aria-valuetext={following ? 'Now' : clockText(minutes)}
        // Moving the time stops following the present; the time is today's, whatever day it was set.
        onChange={(shadeMinutes) => onChange({ shadeMinutes })}
        className="space-y-0.5"
        headerClassName="text-muted-foreground"
      />
    </Labelled>
  )
}
