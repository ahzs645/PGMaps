import { LegendItem, MapGradientLegendItem, MapLegendPanel, MapSwatch } from '@/components/ui/map-panels'
import { ANALYSIS_MODES, type WorkflowOptions } from './analysisWorkflows'
import { MESH_COLOURS, meshCss } from './buildingMesh'
import { CLEARANCE_COLOUR, GAP_COLOURS, PLOT_P95_RAMP } from './workflowMapLayers'
import { isSpeciesMode, SPECIES_COLOURS, speciesLegend } from './species'
import type { LidarController } from './useLidarWorkspace'
import { GROUND_CLASSES } from './types'
import { KeptLegend } from './stand/StandLegend'

/** The map's legend, floating in its bottom-right corner like every other map page's. */
export function LidarLegend({ controller, className }: { controller: LidarController; className?: string }) {
  const {
    summary,
    basemap,
    surfaceVisible,
    raster,
    analysisOptions,
    forestLegend,
    legend,
    workflowProducts,
    workflowRows,
    standLayers,
  } = controller
  if (!summary || !legend) return null
  const names = workflowProducts.data?.species.species
  const kept = standLayers.map((layer) => (
    <KeptLegend
      key={layer.mode}
      layer={layer}
      rows={workflowLegendRows(layer.options, layer.features.length) ?? <SpeciesRows names={names} />}
    />
  ))
  // The open view's analysis switched off in the Layers list: only what is still drawn is explained.
  const { active } = controller.modeState
  if (active && !controller.modeShown(active) && !surfaceVisible)
    return (
      <MapLegendPanel
        title={kept.length ? 'Layers on the map' : 'Analysis hidden'}
        description={kept.length ? undefined : 'Turn it on in Layers.'}
        collapsible
        defaultCollapsed="mobile"
        width="sm"
        className={className}
        aria-label="Processed surface legend"
      >
        {kept}
      </MapLegendPanel>
    )
  const categorical = isSpeciesMode(analysisOptions.mode) && speciesLegend(analysisOptions).categorical
  const forestUnit = isSpeciesMode(analysisOptions.mode)
    ? speciesLegend(analysisOptions).unit
    : analysisOptions.mode === 'texture' || analysisOptions.mode === 'canopy-height'
      ? ' m'
      : analysisOptions.mode === 'edges' || analysisOptions.mode === 'canopy-density'
        ? '%'
        : ''
  const title = forestLegend
    ? forestLegend.label
    : analysisOptions.mode
      ? (ANALYSIS_MODES.find((item) => item.id === analysisOptions.mode)?.label ?? legend.title)
      : surfaceVisible
        ? legend.title
        : standLayers.length
          ? 'Layers on the map'
          : 'Processed surface hidden'
  const rows = workflowLegendRows(analysisOptions, workflowRows.length)
  const ground = !rows && !forestLegend && !controller.regional && surfaceVisible && raster === 'confidence'
  const description =
    controller.regional && surfaceVisible
      ? controller.regional.resolution + ' m grid · experimental · click to inspect'
      : rows
        ? undefined
        : !forestLegend && analysisOptions.mode
          ? ANALYSIS_MODES.find((item) => item.id === analysisOptions.mode)?.note
          : !surfaceVisible && !forestLegend && !standLayers.length
            ? basemap === 'map'
              ? 'Vector context only'
              : basemap === 'satellite'
                ? 'Satellite context only'
                : 'Basemap hidden'
            : undefined
  return (
    <MapLegendPanel
      title={title}
      description={description}
      collapsible
      defaultCollapsed="mobile"
      width={rows ? 'md' : 'sm'}
      className={className}
      aria-label="Processed surface legend"
    >
      {categorical && <SpeciesRows names={names} />}
      {rows}
      {ground &&
        GROUND_CLASSES.map((name, i) => (
          <LegendItem key={name} label={name} color={legend.colors[i]} swatchShape="square" />
        ))}
      {!ground && !rows && (surfaceVisible || forestLegend) && !categorical && (
        <MapGradientLegendItem
          colors={forestLegend?.colors ?? legend.colors}
          ticks={
            forestLegend
              ? [forestLegend.min, `${forestLegend.max}${forestUnit}`]
              : !controller.regional && raster === 'crowns'
                ? ['Categorical regions']
                : [
                    legend.min.toFixed(controller.regional ? 2 : 0),
                    `${legend.max.toFixed(controller.regional ? 2 : 0)} ${legend.unit}`,
                  ]
          }
        />
      )}
      {kept}
    </MapLegendPanel>
  )
}

/** The inventory species' colours. */
function SpeciesRows({ names }: { names?: Record<string, string> }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" aria-label="Species colour legend">
      {Object.entries(SPECIES_COLOURS).map(([code, colour]) => (
        <span key={code} className="flex items-center gap-1" title={names?.[code]}>
          <MapSwatch color={colour} />
          {code}
        </span>
      ))}
      <span className="flex items-center gap-1">
        <MapSwatch className="bg-slate-400" />
        Unknown
      </span>
    </div>
  )
}

/** Coloured rows for the workflow layers drawn in one colour or ramp; null for every other mode. */
function workflowLegendRows(options: WorkflowOptions, shown: number) {
  const count = shown.toLocaleString()
  if (options.mode === 'gaps')
    return (
      <LegendItem
        color={GAP_COLOURS.fill}
        swatchShape="square"
        swatch={
          <MapSwatch
            color={GAP_COLOURS.fill}
            style={{ boxShadow: `inset 0 0 0 1px ${GAP_COLOURS.outline}` }}
            aria-hidden="true"
          />
        }
        label={`${options.enclosed ? 'Enclosed gaps' : 'Gaps'} < ${options.threshold} m`}
        value={count}
      />
    )
  if (options.mode === 'plots')
    return (
      <MapGradientLegendItem
        colors={PLOT_P95_RAMP.map(([, colour]) => colour)}
        ticks={PLOT_P95_RAMP.map(([height], index) =>
          index === PLOT_P95_RAMP.length - 1 ? `${height} m P95` : String(height),
        )}
      />
    )
  if (options.mode === 'clearance')
    return (
      <LegendItem
        color={CLEARANCE_COLOUR}
        swatchShape="line"
        label={`Vegetation ≤ ${options.clearance} m from roof`}
        value={count}
      />
    )
  if (options.mode === 'models')
    return (
      <div className="space-y-0.5">
        <LegendItem color={meshCss(MESH_COLOURS.roof)} swatchShape="square" label="Roofs" />
        <LegendItem color={meshCss(MESH_COLOURS.wall)} swatchShape="square" label="Walls" />
      </div>
    )
  return null
}
