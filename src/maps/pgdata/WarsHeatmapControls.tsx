import { densityScale } from '@/lib/mapApps/thematicLegends'
import { AppSelect } from '@/components/ui/select'
import { MapGradientLegendItem } from '@/components/ui/map-panels'
import { DEFAULT_WARS_HEATMAP, WARS_HEATMAP_PALETTES, type WarsHeatmapSettings } from './warsDensity'
export {
  DEFAULT_WARS_HEATMAP,
  WARS_HEATMAP_PALETTES,
  type WarsHeatmapSettings,
  parseWarsHeatmapSettings,
  serializeWarsHeatmapSettings,
} from './warsDensity'

export function WarsHeatmapGradient({ palette, weighting }: Pick<WarsHeatmapSettings, 'palette' | 'weighting'>) {
  const stops = WARS_HEATMAP_PALETTES[palette].stops
  const density = densityScale(weighting === 'animals' ? 'animals' : 'reports', stops)
  return (
    <MapGradientLegendItem
      colors={stops.map(([density, color]) => `${color} ${density * 100}%`)}
      minLabel={density.minLabel}
      maxLabel={density.maxLabel}
    />
  )
}

export function WarsHeatmapControls({
  settings,
  onChange,
}: {
  settings: WarsHeatmapSettings
  onChange: (settings: WarsHeatmapSettings) => void
}) {
  return (
    <div className="space-y-3 rounded-md border border-border bg-muted/30 p-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-foreground">Heatmap options</span>
        <button
          type="button"
          className="text-2xs text-sky-600 hover:underline dark:text-sky-400"
          onClick={() => onChange({ ...DEFAULT_WARS_HEATMAP })}
        >
          Reset heatmap
        </button>
      </div>
      <label className="block text-xs font-medium">
        Density scale
        <AppSelect
          value={settings.scale}
          onValueChange={(scale) => onChange({ ...settings, scale: scale === 'fixed' ? 'fixed' : 'relative' })}
          options={[
            { value: 'relative', label: 'Relative to current view' },
            { value: 'fixed', label: 'Fixed scale (manual)' },
          ]}
          triggerAriaLabel="Heatmap density scale"
          className="mt-1"
          triggerClassName="h-8 text-xs"
        />
      </label>
      {settings.scale === 'fixed' && (
        <p className="text-2xs leading-relaxed text-muted-foreground">
          Colors keep the same scale when panning or filtering at the same zoom. Lower intensity if the map becomes too
          red.
        </p>
      )}
      <label className="block text-xs font-medium">
        Color palette
        <AppSelect
          value={settings.palette}
          onValueChange={(palette) => onChange({ ...settings, palette: palette as WarsHeatmapSettings['palette'] })}
          options={Object.entries(WARS_HEATMAP_PALETTES).map(([value, { label }]) => ({ value, label }))}
          triggerAriaLabel="Heatmap color palette"
          className="mt-1"
          triggerClassName="h-8 text-xs"
        />
      </label>
      <WarsHeatmapGradient palette={settings.palette} weighting={settings.weighting} />
      <label className="block text-xs font-medium">
        Count by
        <AppSelect
          value={settings.weighting}
          onValueChange={(weighting) =>
            onChange({ ...settings, weighting: weighting as WarsHeatmapSettings['weighting'] })
          }
          options={[
            { value: 'records', label: 'Accident records' },
            { value: 'animals', label: 'Animals involved' },
          ]}
          triggerAriaLabel="Heatmap count by"
          className="mt-1"
          triggerClassName="h-8 text-xs"
        />
      </label>
      {(
        [
          { key: 'intensity', label: 'Intensity', min: 1, max: 200, unit: '%' },
          { key: 'radius', label: 'Radius', min: 5, max: 60, unit: ' px' },
          { key: 'opacity', label: 'Opacity', min: 0, max: 100, unit: '%' },
        ] as const
      ).map(({ key, label, min, max, unit }) => (
        <label key={key} className="block text-xs">
          <span className="flex justify-between">
            <span>{label}</span>
            <span className="tabular-nums text-muted-foreground">
              {settings[key]}
              {unit}
            </span>
          </span>
          <input
            type="range"
            aria-label={`Heatmap ${label.toLowerCase()}`}
            min={min}
            max={max}
            step={1}
            value={settings[key]}
            onChange={(event) => onChange({ ...settings, [key]: Number(event.target.value) })}
            className="mt-1 h-5 w-full cursor-pointer accent-primary"
          />
        </label>
      ))}
    </div>
  )
}
