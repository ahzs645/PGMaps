import { Building2, Layers3, Leaf, TreeDeciduous, TreePine, Trees } from 'lucide-react'
import type { ReactNode } from 'react'
import { MapSwatch } from '@/components/ui/map-panels'
import type { MapLayerSwitch } from '@/components/map-layers/LayerTree'
import type { AnalysisMode } from '../analysisWorkflows'
import { HEATMAP_COLORS, isHeatmapMode } from '../canopyHeatmaps'
import { FOREST_PALETTES, isForestMode } from '../forestry'
import type { LidarLayerGroup } from '../LidarMap'
import { topCount } from '../regional/layers'
import { SPECIES_COLOURS } from '../species'
import type { LidarController } from '../useLidarWorkspace'
import { CLEARANCE_COLOUR, GAP_COLOURS, PLOT_P95_RAMP } from '../workflowMapLayers'
import { CROWN_COLOUR, PLOT_COLOUR } from './mapLayers'
import { modeInfo, modeName, rowMode, STAND_MODE_GROUPS } from './modes'
import { STAND_PLOTS } from './plots'
import type { StandViewId } from './views'

const ICONS: Partial<Record<StandViewId, typeof Layers3>> = {
  canopy: TreeDeciduous,
  trees: TreePine,
  forestry: Trees,
  species: Leaf,
  buildings: Building2,
}
const icon = (view: StandViewId) => {
  const Icon = ICONS[view] ?? Layers3
  return <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
}

/** The colours an analysis is drawn in, light to dark for a ramp. */
function modeColours(mode: AnalysisMode): readonly string[] {
  if (isHeatmapMode(mode)) return HEATMAP_COLORS
  if (isForestMode(mode)) return FOREST_PALETTES[mode].colors
  if (mode === 'trees') return [CROWN_COLOUR]
  if (mode === 'gaps') return [GAP_COLOURS.fill]
  if (mode === 'plots') return PLOT_P95_RAMP.map(([, colour]) => colour)
  if (mode === 'clearance') return [CLEARANCE_COLOUR]
  return Object.values(SPECIES_COLOURS).slice(0, 4)
}
function swatch(colours: readonly string[]): ReactNode {
  return (
    <MapSwatch
      color={colours[0]}
      style={colours.length > 1 ? { backgroundImage: `linear-gradient(90deg, ${colours.join(', ')})` } : undefined}
      aria-hidden="true"
    />
  )
}

/**
 * The stand map's own groups in the Layers pane: every layer its views draw, whichever view is open. Turning one on
 * keeps it on in the other views; the open view's own analysis comes on with the view and goes with it.
 */
export function standLayerGroups(controller: LidarController): LidarLayerGroup[] {
  const { modeState, modeShown, showMode, showOverlay, summary, raster, regional } = controller
  const loading =
    controller.standLayers.length > 0 && !controller.workflowProducts.data && !controller.workflowProducts.error
  const analyses = (modes: readonly AnalysisMode[]) =>
    modes.map((row): MapLayerSwitch => {
      const mode = rowMode(row, modeState)
      const visible = modeShown(mode)
      const open = mode === modeState.active
      return {
        key: row,
        name: modeName(mode),
        description: modeInfo(mode).note,
        visible,
        status: visible && !open && loading ? 'Loading…' : open ? 'This view' : undefined,
        swatch: swatch(modeColours(mode)),
        // *Show all* would stack every analysis at once, so each comes on by its own eye.
        alone: !open,
        onVisibleChange: (on) => showMode(mode, on),
      }
    })
  const groups = STAND_MODE_GROUPS.map(({ view, name, modes }) => ({ view, name, layers: analyses(modes) }))
  const trees = groups.find((group) => group.view === 'trees')!
  trees.layers.push(
    {
      key: 'trees-candidates',
      name: 'Crown candidates',
      description: 'One marker a dominant crown. The Map tab filters them by height.',
      visible: controller.trees,
      swatch: <MapSwatch color="#284b25" shape="dot" style={{ backgroundColor: '#e9ffac' }} aria-hidden="true" />,
      onVisibleChange: (on) => showOverlay('trees', on),
    },
    {
      key: 'trees-reference',
      name: 'GeoLibre tree test · 1 ha',
      description: 'What GeoLibre found in a one-hectare test area.',
      visible: controller.reference,
      swatch: <MapSwatch color="#e052d2" shape="dot" aria-hidden="true" />,
      onVisibleChange: (on) => showOverlay('reference', on),
    },
  )
  if (controller.regionalAvailable)
    trees.layers.push({
      key: 'trees-tops',
      name: 'Treetops ≥4 m',
      description: `${topCount.toLocaleString('en-CA')} canopy peaks by FAIB’s method. Not checked in the field.`,
      visible: controller.showTops,
      swatch: <MapSwatch color="#ffcd38" shape="dot" aria-hidden="true" />,
      alone: true,
      onVisibleChange: (on) => showOverlay('tops', on),
    })
  return [
    {
      name: 'Survey',
      title: 'The LiDAR itself, and the plots the 3D explorer opens',
      icon: icon('stand'),
      layers: [
        {
          key: 'survey-plots',
          name: '3D explorer plots',
          description: `${STAND_PLOTS.length} plots of 50 m. Click an outline to open its points in the 3D explorer.`,
          visible: controller.plotsVisible,
          swatch: <MapSwatch color={PLOT_COLOUR} active={false} aria-hidden="true" />,
          onVisibleChange: controller.setPlotsVisible,
        },
        {
          key: 'survey-surface',
          name: (regional ?? summary?.rasters[raster])?.title ?? 'Processed surface',
          description: 'The processed surface chosen in the Map tab.',
          visible: controller.surfaceVisible,
          swatch: swatch((regional ?? summary?.rasters[raster])?.colors ?? ['#94a3b8']),
          onVisibleChange: (on) => showOverlay('surface', on),
        },
        {
          key: 'survey-points',
          name: '3D LiDAR points',
          description: 'The original returns, streamed over the map. Large.',
          visible: controller.cloud,
          alone: true,
          onVisibleChange: controller.setCloud,
        },
      ],
    },
    ...groups.map(({ view, name, layers }) => ({ name, icon: icon(view), layers })),
    {
      name: 'Buildings',
      icon: icon('buildings'),
      layers: [
        {
          key: 'buildings-roofs',
          name: 'Roof-like planar patches',
          description: 'Flat patches that may be roofs. Not verified buildings.',
          visible: controller.buildings,
          swatch: <MapSwatch color="#ffb347" aria-hidden="true" />,
          onVisibleChange: (on) => showOverlay('buildings', on),
        },
      ],
    },
  ]
}
