import {
  Download,
  Flame,
  LayoutPanelTop,
  LayoutTemplate,
  ListChecks,
  Map as MapIcon,
  Maximize,
  PanelLeft,
  PenLine,
  Ruler,
  SlidersHorizontal,
  Trash2,
  Upload,
  type LucideIcon,
} from 'lucide-react'
import type { CommandDef } from '@/components/interfaces/workspaceKit'

/** The tool's three steps, each a workflow editor: a sidebar tab in Guided mode, a ribbon tab's task pane in Ribbon. */
export const VOLUME_EDITORS = ['area', 'sources', 'settings'] as const
export type VolumeEditor = (typeof VOLUME_EDITORS)[number]

export const VOLUME_STEPS: { id: VolumeEditor; number: number; label: string; title: string }[] = [
  { id: 'area', number: 1, label: 'Area', title: 'The blocks or area to estimate: import, draw, or use the view' },
  { id: 'sources', number: 2, label: 'Sources', title: 'What can estimate volume here, and the files you bring' },
  { id: 'settings', number: 3, label: 'Settings', title: 'Utilization, dead volume and age for the inventory' },
]

const editor = (label: string, icon: LucideIcon, id: VolumeEditor, description: string): CommandDef => ({
  label,
  icon,
  kind: 'editor',
  editor: id,
  description,
})

/**
 * Every command the timber volume tool offers, defined once. Its layouts
 * (`public/timber-volume-layouts.json`) arrange these IDs; the page supplies one handler and one state
 * per ID. `controls`, `export`, `chooseInterface`, `customizeRibbon` and `fullscreen` mean what they
 * mean in the road designer and the other tools. Each command has its own icon (`layouts.test.ts`).
 */
export const volumeCommands = {
  controls: { label: 'Volume steps', icon: PanelLeft, description: 'Show or hide the sidebar with the steps.' },
  area: editor('Area', Ruler, 'area', 'Import blocks, draw an area, or use the map view.'),
  sources: editor('Sources', ListChecks, 'sources', 'What can estimate volume here, and the volume files you bring.'),
  settings: editor(
    'Settings',
    SlidersHorizontal,
    'settings',
    'Utilization, dead volume and stand age for the inventory.',
  ),
  importFiles: {
    label: 'Import files',
    icon: Upload,
    description:
      'Blocks (shapefile, KML, GeoJSON) become areas; a volume GeoTIFF or a polygon layer with an m³/ha field becomes a source.',
  },
  drawArea: {
    label: 'Draw area',
    icon: PenLine,
    altLabels: ['Finish area'],
    description: 'Draw an area on the map. Click corners; click the first or double-click to finish.',
  },
  clearAreas: { label: 'Clear areas', icon: Trash2, description: 'Remove every area and its estimates.' },
  heatMap: {
    label: 'Volume heat map',
    icon: Flame,
    description:
      'Inventory volume per hectare over the whole view, by stand, from zoom 12: a scouting map, not a total.',
  },
  fitArea: { label: 'Fit to areas', icon: MapIcon, description: 'Zoom the map to the areas.' },
  export: {
    label: 'Save & export',
    icon: Download,
    description:
      'The estimates with their definitions as CSV, the inventory pieces as GeoJSON, and a README, in one ZIP.',
  },
  customizeRibbon: { label: 'Customize ribbon', icon: LayoutPanelTop, kind: 'pane' },
  chooseInterface: { label: 'Switch interface', icon: LayoutTemplate, kind: 'pane' },
  fullscreen: { label: 'Full screen', icon: Maximize },
} satisfies Record<string, CommandDef>

export type VolumeCommand = keyof typeof volumeCommands
export const volumeCommandIds = Object.keys(volumeCommands) as VolumeCommand[]
