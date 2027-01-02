import { useMemo } from 'react'
import { numericDomain } from '@pgmaps/geo-toolkit/scales'
import { StyledSelect } from '@/components/ui/form-field'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { SELECT, ScaleBar } from '../DisplayControls'
import { resolveRamp } from '../attributes'
import type { Cloud } from '../cloud'
import { TILE_METRICS, type TileMetric } from '../tileMetrics'
import { num } from '../viewState'
import { tileProduct, type PointColour, type TileMode } from './overlays'
import type { Sheet } from './stack'

export type ReturnStyle = { visible: boolean; colour: PointColour; size: number }

export function ReturnControls({
  cloud,
  style,
  update,
}: {
  cloud: Cloud
  style: ReturnStyle
  update: (style: ReturnStyle) => void
}) {
  const intensity = useMemo(() => (cloud.intensity ? numericDomain(cloud.intensity) : null), [cloud.intensity])
  const domain = style.colour === 'height' ? cloud.heightRange : style.colour === 'intensity' ? intensity : null
  const gradient = useMemo(
    () => (style.visible && domain ? resolveRamp(domain, 'Forest').gradient : null),
    [domain, style.visible],
  )
  return (
    <div className="space-y-2">
      <ToggleRow
        label="Loaded points"
        tone="teal"
        active={style.visible}
        onClick={() => update({ ...style, visible: !style.visible })}
      />
      {style.visible && (
        <>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {num(cloud.ids.length)} returns at their measured XY. Normalized heights use a separate base above the
            sheets, at actual scale.
          </p>
          <StyledSelect
            aria-label="Point colour"
            className={SELECT + ' w-full'}
            value={style.colour}
            onChange={(e) => update({ ...style, colour: e.target.value as PointColour })}
          >
            <option value="height">Height above ground</option>
            {cloud.rgb && <option value="rgb">True colour (RGB)</option>}
            {cloud.intensity && <option value="intensity">Intensity</option>}
          </StyledSelect>
          {domain && gradient && (
            <ScaleBar
              domain={domain}
              gradient={gradient}
              format={(v) => (style.colour === 'height' ? num(v, 2) + ' m' : num(v))}
            />
          )}
          <NumericRangeField
            label="Point size"
            min={1}
            max={6}
            step={0.5}
            unit="px"
            value={style.size}
            onChange={(size) => update({ ...style, size })}
          />
        </>
      )}
    </div>
  )
}

/** A sheet recoloured by another metric or model. Limits belong to the old values, so they start over. */
export function metricPatch(cloud: Cloud, key: TileMetric, mode: TileMode): Partial<Sheet> {
  return { ...tileProduct(cloud, key, mode), mask: false, reverse: false, range: null }
}

const groups = [...new Set(TILE_METRICS.map((m) => m.group))]

export function MetricControls({
  cloud,
  sheet,
  onChange,
}: {
  cloud: Cloud
  sheet: Sheet
  onChange: (patch: Partial<Sheet>) => void
}) {
  if (!sheet.tile || !cloud.tiles) return null
  const { key, mode } = sheet.tile
  const info = TILE_METRICS.find((m) => m.key === key)!
  const change = (next: TileMetric, comparison: TileMode) => onChange(metricPatch(cloud, next, comparison))
  return (
    <div className="space-y-2">
      <StyledSelect
        value={key}
        aria-label="Structural metric"
        className={SELECT + ' w-full'}
        onChange={(e) => change(e.target.value as TileMetric, mode)}
      >
        {groups.map((group) => (
          <optgroup label={group} key={group}>
            {TILE_METRICS.filter((m) => m.group === group).map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
              </option>
            ))}
          </optgroup>
        ))}
      </StyledSelect>
      {info.modelDependent ? (
        <SegmentedControl<TileMode>
          label="Tile classification"
          value={mode}
          onChange={(v) => change(key, v)}
          options={[
            { value: 'fm', label: 'FM', title: 'ForestMamba' },
            { value: 'sat', label: 'SAT', title: 'SegmentAnyTree' },
            { value: 'delta', label: 'FM − SAT' },
          ]}
          size="sm"
        />
      ) : null}
      <p className="text-[11px] text-muted-foreground">
        {info.modelDependent ? sheet.model : 'Shared by both models'} · {sheet.tile.unit || 'Unitless'}
      </p>
    </div>
  )
}
