import { useEffect, useState, type ReactNode } from 'react'
import { Layers, Sun, Waves } from 'lucide-react'
import {
  TERRAIN_ASPECT_FLAT_COLOR,
  TERRAIN_ASPECT_STOPS,
  TERRAIN_ELEVATION_COLORS,
  TERRAIN_SLOPE_STOPS,
  type TerrainDisplay,
} from '@pgmaps/geo-toolkit/grids'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import {
  CollapsibleSection,
  InlineAlert,
  KeyValueRows,
  LegendItem,
  MapGradientLegendItem,
  SidebarSection,
} from '@/components/ui/map-panels'
import { NumericRangeField, type NumericRangeFieldProps } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { downloadText } from '@/lib/download'
import { formatNumber, formatPercent } from '@/lib/format'
import { panelToggle } from '../panels'
import type { Surface } from './sources'
import { contourGeoJson, terrainCsv } from './render'
import { MODES, type Mode, type PositionSettings, type TerrainLayer } from './analysis'
import { AnalysisLegend } from './AnalysisLegend'
import { ReliefPreview } from './ReliefPreview'

export const INITIAL_LIGHT = { sunAzimuth: 315, sunElevation: 45 }

type Props = {
  display: TerrainDisplay
  surface: Surface
  insideCells: number
  mode: TerrainLayer
  onMode: (mode: Mode) => void
  onPosition: (position: PositionSettings) => void
  opacity: number
  onOpacity: (opacity: number) => void
  contours: boolean
  onContours: (visible: boolean) => void
  interval: number
  onInterval: (interval: number) => void
  light: typeof INITIAL_LIGHT
  onLight: (light: typeof INITIAL_LIGHT) => void
  waterLevel: number | undefined
  onWater: (value: number | undefined) => void
  drainage: ReactNode
}

const metres = (n: number) => `${formatNumber(n, { maximumFractionDigits: 2 })} m`

function TerrainLegend({ mode, display }: { mode: Extract<TerrainLayer, string>; display: TerrainDisplay }) {
  const [min, max] = display.elevationRange
  switch (mode) {
    case 'elevation':
      return min === max ? (
        <LegendItem color={TERRAIN_ELEVATION_COLORS[0]} label={`Level terrain · ${metres(min)}`} />
      ) : (
        <MapGradientLegendItem colors={TERRAIN_ELEVATION_COLORS} minLabel={metres(min)} maxLabel={metres(max)} />
      )
    case 'slope': {
      const upper = TERRAIN_SLOPE_STOPS[TERRAIN_SLOPE_STOPS.length - 1].value
      return (
        <MapGradientLegendItem
          colors={TERRAIN_SLOPE_STOPS.map((stop) => `${stop.color} ${(stop.value / upper) * 100}%`)}
          minLabel="0°"
          maxLabel={`${upper}°+`}
        />
      )
    }
    case 'aspect':
      return (
        <>
          <div className="relative">
            <MapGradientLegendItem
              aria-label="Downslope direction clockwise from north"
              colors={TERRAIN_ASPECT_STOPS.map((stop) => stop.color)}
              minLabel="N"
              maxLabel="N"
            />
            {TERRAIN_ASPECT_STOPS.slice(1, -1).map((stop) => (
              <span
                className="absolute bottom-0 -translate-x-1/2 text-xs text-muted-foreground"
                style={{ left: `${stop.value / 3.6}%` }}
                key={stop.value}
              >
                {stop.label}
              </span>
            ))}
          </div>
          <LegendItem color={TERRAIN_ASPECT_FLAT_COLOR} label="Flat terrain · colours show downslope direction" />
        </>
      )
    case 'hillshade':
      return <MapGradientLegendItem colors={['#373737', '#ffffff']} minLabel="Facing away" maxLabel="Facing light" />
  }
}

/** Keep range feedback local until the user pauses, then rebuild the bounded preview. */
function PreviewRange({ value, onChange, ...props }: NumericRangeFieldProps) {
  const [draft, setDraft] = useState(value)
  useEffect(() => {
    if (draft === value) return
    const timer = setTimeout(() => onChange(draft), 120)
    return () => clearTimeout(timer)
  }, [draft, value, onChange])
  return (
    <NumericRangeField
      value={draft}
      onChange={setDraft}
      display={props.unit === 'm' ? metres(draft) : undefined}
      {...props}
    />
  )
}

export function DisplayPanel({
  display,
  surface,
  insideCells,
  mode,
  onMode,
  onPosition,
  opacity,
  onOpacity,
  contours,
  onContours,
  interval,
  onInterval,
  light,
  onLight,
  waterLevel,
  onWater,
  drainage,
}: Props) {
  const [min, max] = display.elevationRange
  const step = max - min > 50 ? 0.5 : 0.01
  const [lightingOpen, setLightingOpen] = useState(mode === 'hillshade')
  return (
    <>
      <SidebarSection
        title="Surface"
        className="space-y-3 text-xs"
        actions={<span className="text-xs text-muted-foreground">{metres(max - min)} relief</span>}
      >
        <SegmentedControl
          size="sm"
          label="Terrain view"
          className="grid grid-cols-3"
          value={typeof mode === 'string' ? mode : mode.kind}
          options={MODES}
          onChange={(next) => {
            if (next === 'hillshade') setLightingOpen(true)
            onMode(next)
          }}
        />
        {typeof mode === 'string' ? (
          <TerrainLegend mode={mode} display={display} />
        ) : (
          <AnalysisLegend layer={mode} coveredCells={display.coveredCells} onPosition={onPosition} />
        )}
        <ReliefPreview mode={mode} surface={surface} display={display} />
        <NumericRangeField label="Terrain opacity" value={opacity} unit="%" onChange={onOpacity} />
        <div className="grid grid-cols-2 gap-2">
          <ToggleRow
            label="Contours"
            icon={Layers}
            active={contours}
            onClick={() => onContours(!contours)}
            tone="teal"
          />
          <ToggleRow
            label="Water level"
            icon={Waves}
            active={waterLevel != null}
            onClick={() =>
              onWater(waterLevel == null ? Math.round((min + (max - min) * 0.25) / step) * step : undefined)
            }
          />
        </div>
        {contours && (
          <SelectField
            label="Contour interval"
            aria-label="Contour interval"
            value={interval}
            onChange={(e) => onInterval(Number(e.target.value))}
            description={
              display.contoursOmitted
                ? 'Too many crossings to draw contours.'
                : !display.contours.features.length
                  ? 'No contour crosses the sampled surface at this interval.'
                  : display.contourInterval !== interval
                    ? `Adjusted to ${metres(display.contourInterval)} to limit the number of segments.`
                    : `Heavier lines every ${metres(display.contourInterval * 5)}.`
            }
          >
            {[1, 2, 5, 10, 20, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n} m
              </option>
            ))}
          </SelectField>
        )}
        {waterLevel != null && (
          <>
            <PreviewRange
              label="Water elevation"
              unit="m"
              step={step}
              min={Math.floor(min / step) * step - step}
              max={Math.ceil(max / step) * step}
              value={waterLevel}
              onChange={onWater}
            />
            <InlineAlert>
              {formatPercent(display.submergedCells / display.coveredCells)} of covered cells are at or below{' '}
              {metres(waterLevel)}. This threshold ignores water connectivity and flow.
            </InlineAlert>
          </>
        )}
      </SidebarSection>
      <CollapsibleSection
        label="Lighting"
        toggleProps={panelToggle('lighting')}
        icon={Sun}
        summary={`${light.sunAzimuth}° · ${light.sunElevation}°`}
        open={lightingOpen}
        onOpenChange={setLightingOpen}
        contentClassName="space-y-3 px-4 pb-4 text-xs"
      >
        <PreviewRange
          label="Sun azimuth"
          unit="°"
          max={359}
          value={light.sunAzimuth}
          onChange={(sunAzimuth) => onLight({ ...light, sunAzimuth })}
        />
        <PreviewRange
          label="Sun elevation"
          unit="°"
          max={90}
          value={light.sunElevation}
          onChange={(sunElevation) => onLight({ ...light, sunElevation })}
        />
        <p className="text-muted-foreground">
          Azimuth runs clockwise from north. Light direction affects the relief model, elevation and hillshade. Shading
          uses surface orientation only.
        </p>
      </CollapsibleSection>
      {drainage}
      <SidebarSection title="Terrain data" className="space-y-3">
        <KeyValueRows
          rows={[
            {
              label: surface.kind === 'streets' ? 'Interpolated spacing' : 'Source spacing',
              value: surface.spacing == null ? 'Synthetic surface' : metres(surface.spacing),
            },
            {
              label: 'Preview grid',
              value: `${display.grid.width} × ${display.grid.height} · ${metres(display.resolutionM)}`,
            },
            {
              label: 'Site cells covered',
              value: `${formatNumber(display.coveredCells)} / ${formatNumber(insideCells)} · ${formatPercent(display.coveredCells / insideCells)}`,
            },
          ]}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => downloadText(terrainCsv(surface, display, mode), `${surface.kind}-terrain.csv`, 'text/csv')}
          >
            Terrain grid CSV
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!display.contours.features.length}
            onClick={() =>
              downloadText(contourGeoJson(surface, display), `${surface.kind}-contours.geojson`, 'application/geo+json')
            }
          >
            Contour GeoJSON
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {typeof mode !== 'string' &&
            (mode.kind === 'position'
              ? 'The grid CSV includes the radius, relief threshold, position index and class. '
              : 'The grid CSV includes depth to spill and static storage per cell. ')}
          Hover or tap the site for a source elevation. Grid and contour exports use preview samples. Elevation stays
          blank outside the site and where source data is missing. The 3D model uses local metres at true vertical
          scale.
        </p>
      </SidebarSection>
    </>
  )
}
