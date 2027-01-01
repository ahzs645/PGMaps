import { LegendItem, MapGradientLegendItem } from '@/components/ui/map-panels'
import { heatmapLegend, isHeatmapMode } from '../canopyHeatmaps'
import { FOREST_PALETTES, isForestMode } from '../forestry'
import { isSpeciesMode, speciesLegend } from '../species'
import { CROWN_COLOUR, type StandLayer } from './mapLayers'
import { modeName } from './modes'

/** What one analysis kept on the map means, as the open view's own legend would say it. `rows` are its counted ones. */
export function KeptLegend({ layer, rows }: { layer: StandLayer; rows: React.ReactNode }) {
  const { mode, options } = layer
  if (mode === 'trees')
    return (
      <div className="mt-2 border-t border-border pt-2">
        <LegendItem
          color={CROWN_COLOUR}
          swatchShape="line"
          label={modeName(mode)}
          value={layer.features.length.toLocaleString()}
        />
      </div>
    )
  const ramp = isHeatmapMode(mode)
    ? heatmapLegend(options)
    : isForestMode(mode)
      ? { ...FOREST_PALETTES[mode], unit: '' }
      : isSpeciesMode(mode) && !speciesLegend(options).categorical
        ? speciesLegend(options)
        : null
  return (
    <div className="mt-2 border-t border-border pt-2">
      <p className="mb-1 text-xs font-medium">{ramp?.label ?? modeName(mode)}</p>
      {ramp ? (
        <MapGradientLegendItem colors={[...ramp.colors]} ticks={[ramp.min, `${ramp.max} ${ramp.unit}`.trim()]} />
      ) : (
        rows
      )}
    </div>
  )
}
