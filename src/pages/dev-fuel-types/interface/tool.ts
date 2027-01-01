import { BookOpen, ExternalLink, Leaf } from 'lucide-react'
import { defineStepTool, sharedCommands, stepCommand, type OwnCommand } from '@/components/interfaces/stepTool'
import type { CommandDef } from '@/components/interfaces/workspaceKit'
import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

export type FuelStep = 'season' | 'method'
/** Every command, defined once; `public/fuel-types-layouts.json` arranges them. Each has its own icon (`forestryTools.test.ts`). */
export const fuelCommands = {
  ...sharedCommands('Fuel type settings'),
  season: stepCommand('season', 'Season', Leaf, 'Growing or dormant season, and the year ages are counted to.'),
  method: stepCommand('method', 'Method', BookOpen, 'How each stand gets its fuel type.'),
  openSource: {
    label: 'Inventory record',
    icon: ExternalLink,
    description: 'The provincial vegetation inventory in the BC Data Catalogue.',
  },
} satisfies Record<string, CommandDef>
export type FuelCommand = OwnCommand<keyof typeof fuelCommands, FuelStep>

const WORKSPACE: TiledWorkspaceConfig<'map' | 'types', 'map-types' | 'map' | 'types'> = {
  namespace: 'fuel-types',
  defaultPreset: 'map-types',
  panes: [
    { id: 'map', label: 'Fuel map' },
    { id: 'types', label: 'Fuel types' },
  ],
  presets: [
    { id: 'map-types', label: 'Map · fuel types', hidden: [], thumbnail: ['row-span-2', 'row-span-2'] },
    { id: 'map', label: 'Map only', hidden: ['types'], thumbnail: ['col-span-2 row-span-2'] },
    { id: 'types', label: 'Fuel types only', hidden: ['map'], thumbnail: ['col-span-2 row-span-2'] },
  ],
}
const COLUMNS: TileColumnSpec<'map' | 'types'>[] = [
  { id: 'map-column', label: 'map', size: 1.8, min: 280, panes: [{ id: 'map', label: 'map', min: 220 }] },
  {
    id: 'types-column',
    label: 'fuel types',
    size: 1,
    min: 300,
    panes: [{ id: 'types', label: 'fuel types', min: 160 }],
  },
]

/** Fuel types on the shared interfaces (`pgmaps-fuel-types-…`). */
export const FUEL_TOOL = defineStepTool({
  storage: 'fuel-types',
  title: 'Fuel types',
  file: 'fuel-types-layouts.json',
  stepsTitle: 'Fuel type settings',
  commands: fuelCommands,
  widgets: { seasonPicker: 'Season', yearField: 'Count years to' },
  steps: [
    { id: 'season', number: 1, label: 'Season', title: 'Season and year' },
    { id: 'method', number: 2, label: 'Method', title: 'How the types are assigned' },
  ],
  workspace: WORKSPACE,
  columns: COLUMNS,
  guided: 'Set the season in the sidebar beside the map and the hectares of each fuel type.',
  headerTools: ['controls', 'seasonPicker', 'presets', 'interfaceSwitch', 'fullscreen'],
  headerGroups: { seasonPicker: 'view', yearField: 'view', openSource: 'more', projectInfo: 'more' },
  phoneHeaderTools: ['seasonPicker'],
})
