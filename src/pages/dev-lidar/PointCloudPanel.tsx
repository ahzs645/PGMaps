import { useEffect, useReducer } from 'react'
import { COLOR_RAMPS, COLOR_RAMP_KIND_LABELS } from '@pgmaps/geo-toolkit/scales/colorRamps'
import { isCustomRampId } from '@pgmaps/geo-toolkit/scales/customRamps'
import { useCustomRamps } from '@pgmaps/geo-toolkit/ui/custom-ramps'
import {
  getClassificationColor,
  getClassificationName,
  type ColorRangeConfig,
  type ColorSchemeType,
  type LidarControl,
} from 'maplibre-gl-lidar'
import { Button } from '@/components/ui/button'
import { CheckboxField, SelectField } from '@/components/ui/form-field'
import { MapGradientLegendItem, MapSwatch } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { RampField } from '@/components/ui/ramp-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { customRampStore } from '@/lib/customRamps'
import { DEFAULT_LOCALE } from '@/lib/format'
import { pointRampColors, type PointRampChoice } from './pointCloudRamp'

const RAMP_OPTIONS = COLOR_RAMPS.map((ramp) => ({
  id: ramp.id,
  label: ramp.label,
  colors: ramp.colors,
  group: COLOR_RAMP_KIND_LABELS[ramp.kind],
}))

const DEFAULT_RANGE: ColorRangeConfig = { mode: 'percentile', percentileLow: 2, percentileHigh: 98 }
/** LAS stores intensity as an unsigned 16-bit number. */
const INTENSITY_LIMITS = { min: 0, max: 65_535 }

/** Re-render when the control reports a change, so the panel always shows the control's own state. */
function useControlState(control: LidarControl | null) {
  const [, bump] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (!control) return
    const events = ['statechange', 'stylechange', 'load', 'unload'] as const
    events.forEach((event) => control.on(event, bump))
    return () => events.forEach((event) => control.off(event, bump))
  }, [control])
  return control?.getState() ?? null
}

/**
 * PGMaps' panel for the 3D point cloud: colour, size and what is drawn, in the application's own
 * fields and ramps. It drives maplibre-gl-lidar's control, whose own panel stays hidden.
 */
export function PointCloudPanel({
  control,
  color,
  onColor,
  ramp,
  onRamp,
}: {
  control: LidarControl | null
  color: ColorSchemeType
  onColor: (color: ColorSchemeType) => void
  ramp: PointRampChoice
  onRamp: (ramp: PointRampChoice) => void
}) {
  const state = useControlState(control)
  const customRamps = useCustomRamps(customRampStore)
  if (!control || !state)
    return <p className="p-2.5 text-xs text-muted-foreground">The point cloud is not ready yet.</p>
  const cloud = state.pointClouds[0]
  const scaled = color === 'elevation' || color === 'intensity'
  const range = state.colorRange ?? DEFAULT_RANGE
  const bounds = state.computedColorBounds
  const unit = color === 'elevation' ? ' m' : ''
  const limits =
    color === 'elevation'
      ? { min: Math.floor(cloud?.bounds.minZ ?? 0), max: Math.ceil(cloud?.bounds.maxZ ?? 1) }
      : INTENSITY_LIMITS
  const setRange = (patch: Partial<ColorRangeConfig>) => control.setColorRange({ ...range, ...patch })
  const classes = color === 'classification' ? control.getAvailableClassifications() : []
  const hidden = new Set(control.getHiddenClassifications())

  return (
    <div className="space-y-3 p-2.5 text-xs">
      <SelectField label="Colour by" value={color} onChange={(e) => onColor(e.target.value as ColorSchemeType)}>
        <option value="elevation">Elevation</option>
        <option value="intensity">Intensity</option>
        <option value="classification">Classification</option>
      </SelectField>
      {scaled && (
        <>
          <RampField
            label="Point colours"
            value={ramp.ramp}
            ramps={RAMP_OPTIONS}
            reverse={ramp.reverse}
            onReverseChange={(reverse) => onRamp({ ...ramp, reverse })}
            custom={{ ramps: customRamps, onSave: customRampStore.save, onDelete: customRampStore.remove }}
            onChange={(id, colors) =>
              // A ramp of the person's own travels with the choice as its colours.
              onRamp({ ramp: id, reverse: ramp.reverse, ...(isCustomRampId(id) ? { rampColors: [...colors] } : {}) })
            }
          />
          {bounds && (
            <MapGradientLegendItem
              colors={pointRampColors(ramp)}
              ticks={[
                bounds.min.toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: 0 }),
                bounds.max.toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: 0 }) + unit,
              ]}
            />
          )}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <SegmentedControl
                label="Colour range"
                size="sm"
                fullWidth={false}
                value={range.mode}
                options={[
                  { value: 'percentile', label: 'Percentile' },
                  { value: 'absolute', label: 'Absolute' },
                ]}
                onChange={(mode) =>
                  setRange(
                    mode === 'absolute'
                      ? { mode, absoluteMin: bounds?.min ?? limits.min, absoluteMax: bounds?.max ?? limits.max }
                      : { mode },
                  )
                }
              />
              <TextButton onClick={() => control.setColorRange(DEFAULT_RANGE)}>Reset</TextButton>
            </div>
            {range.mode === 'percentile' ? (
              <>
                <NumericRangeField
                  label="Low"
                  min={0}
                  max={49}
                  step={1}
                  value={range.percentileLow}
                  display={`${range.percentileLow}%`}
                  onChange={(percentileLow) => setRange({ percentileLow })}
                />
                <NumericRangeField
                  label="High"
                  min={51}
                  max={100}
                  step={1}
                  value={range.percentileHigh}
                  display={`${range.percentileHigh}%`}
                  onChange={(percentileHigh) => setRange({ percentileHigh })}
                />
              </>
            ) : (
              <>
                <NumericRangeField
                  label="From"
                  min={limits.min}
                  max={limits.max}
                  step={1}
                  value={range.absoluteMin ?? limits.min}
                  display={`${Math.round(range.absoluteMin ?? limits.min)}${unit}`}
                  onChange={(absoluteMin) =>
                    setRange({ absoluteMin: Math.min(absoluteMin, range.absoluteMax ?? limits.max) })
                  }
                />
                <NumericRangeField
                  label="To"
                  min={limits.min}
                  max={limits.max}
                  step={1}
                  value={range.absoluteMax ?? limits.max}
                  display={`${Math.round(range.absoluteMax ?? limits.max)}${unit}`}
                  onChange={(absoluteMax) =>
                    setRange({ absoluteMax: Math.max(absoluteMax, range.absoluteMin ?? limits.min) })
                  }
                />
              </>
            )}
          </div>
        </>
      )}
      {color === 'classification' && (
        <div className="space-y-1" role="group" aria-label="Classes drawn">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">Classes</span>
            <span className="flex gap-2">
              <TextButton onClick={() => control.showAllClassifications()}>Show all</TextButton>
              <TextButton onClick={() => control.hideAllClassifications()}>Hide all</TextButton>
            </span>
          </div>
          {classes.length === 0 && <p className="text-muted-foreground">No classes in the loaded points yet.</p>}
          {classes.map((code) => (
            <CheckboxField
              key={code}
              checked={!hidden.has(code)}
              onCheckedChange={(visible) => control.setClassificationVisibility(code, visible)}
              label={
                <span className="flex items-center gap-1.5">
                  <MapSwatch color={`rgb(${getClassificationColor(code).join(',')})`} />
                  {getClassificationName(code)} ({code})
                </span>
              }
            />
          ))}
        </div>
      )}
      <NumericRangeField
        label="Point size"
        min={1}
        max={10}
        step={0.5}
        value={state.pointSize}
        display={`${state.pointSize} px`}
        onChange={(size) => control.setPointSize(size)}
      />
      <NumericRangeField
        label="Opacity"
        min={0.1}
        max={1}
        step={0.05}
        value={state.opacity}
        display={`${Math.round(state.opacity * 100)}%`}
        onChange={(opacity) => control.setOpacity(opacity)}
      />
      <CheckboxField
        label="Show a point's values on click"
        checked={state.pickable}
        onCheckedChange={(pickable) => control.setPickable(pickable)}
      />
      {cloud && (
        <div className="flex items-center justify-between gap-2 border-t pt-2">
          <span className="min-w-0 truncate text-muted-foreground" title={cloud.name}>
            {cloud.pointCount.toLocaleString(DEFAULT_LOCALE)} points
          </span>
          <Button size="sm" variant="outline" onClick={() => control.flyToPointCloud(cloud.id)}>
            Zoom to points
          </Button>
        </div>
      )}
    </div>
  )
}
