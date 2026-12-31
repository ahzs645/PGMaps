import { Axe, Download, Droplets, FileText, Info, Map as MapIcon, Scale, ScrollText, Search } from 'lucide-react'
import { defineStepTool, sharedCommands, stepCommand, type OwnCommand } from '@/components/interfaces/stepTool'
import type { CommandDef } from '@/components/interfaces/workspaceKit'
import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

export type EcaStep = 'watershed' | 'scenario' | 'orders' | 'about'
/** Every command, defined once; `public/eca-layouts.json` arranges them. Each has its own icon (`forestryTools.test.ts`). */
export const ecaCommands = {
  ...sharedCommands('Assessment steps'),
  watershed: stepCommand('watershed', 'Watershed', Droplets, 'The boundary to assess, and the ones round a block.'),
  scenario: stepCommand('scenario', 'Scenario', Axe, 'New clearing, recovery, fire effect and a target.'),
  orders: stepCommand('orders', 'Orders', ScrollText, 'Watershed objectives and their limits.'),
  about: stepCommand('about', 'About', Info, 'Data, assumptions, limitations and practice files.'),
  findWatersheds: {
    label: 'Find watersheds',
    icon: Search,
    description: 'Boundaries that overlap the block. Sends its bounding box to DataBC.',
  },
  basemap: { label: 'Basemap', icon: MapIcon, description: 'Show streets and terrain under the watershed.' },
  legalReview: { label: 'Legal review', icon: Scale, description: 'Check the rules that apply to the block.' },
  licence: { label: 'Data licence', icon: FileText, description: 'Open Government Licence – British Columbia.' },
  export: { label: 'Save & export', icon: Download, description: 'The figures, inputs and sources as JSON.' },
} satisfies Record<string, CommandDef>
export type EcaCommand = OwnCommand<keyof typeof ecaCommands, EcaStep>

const WORKSPACE: TiledWorkspaceConfig<'map' | 'recovery', 'map-recovery' | 'map' | 'recovery'> = {
  namespace: 'eca',
  defaultPreset: 'map-recovery',
  panes: [
    { id: 'map', label: 'Watershed map' },
    { id: 'recovery', label: 'Recovery' },
  ],
  presets: [
    { id: 'map-recovery', label: 'Map · recovery', hidden: [], thumbnail: ['row-span-2', 'row-span-2'] },
    { id: 'map', label: 'Map only', hidden: ['recovery'], thumbnail: ['col-span-2 row-span-2'] },
    { id: 'recovery', label: 'Recovery only', hidden: ['map'], thumbnail: ['col-span-2 row-span-2'] },
  ],
}
const COLUMNS: TileColumnSpec<'map' | 'recovery'>[] = [
  { id: 'map-column', label: 'map', size: 1.2, min: 280, panes: [{ id: 'map', label: 'map', min: 220 }] },
  {
    id: 'recovery-column',
    label: 'recovery',
    size: 1,
    min: 300,
    panes: [{ id: 'recovery', label: 'recovery', min: 160 }],
  },
]

/** Watershed ECA on the shared interfaces (`pgmaps-eca-…`). */
export const ECA_TOOL = defineStepTool({
  storage: 'eca',
  title: 'Watershed ECA',
  file: 'eca-layouts.json',
  stepsTitle: 'Assessment steps',
  commands: ecaCommands,
  widgets: { basinPicker: 'Assessment boundary', recoveryField: 'Full recovery (years)' },
  steps: [
    { id: 'watershed', number: 1, label: 'Watershed', title: 'The boundary to assess' },
    { id: 'scenario', number: 2, label: 'Scenario', title: 'Clearing and recovery' },
    { id: 'orders', number: 3, label: 'Orders', title: 'Watershed objectives' },
    { id: 'about', number: 4, label: 'About', title: 'Data, assumptions and practice files' },
  ],
  workspace: WORKSPACE,
  columns: COLUMNS,
  guided: 'Choose a watershed, set the clearing and recovery, and check the orders in the sidebar.',
  headerTools: ['controls', 'basinPicker', 'presets', 'export', 'interfaceSwitch', 'fullscreen'],
  headerGroups: {
    basinPicker: 'view',
    recoveryField: 'view',
    findWatersheds: 'more',
    basemap: 'view',
    legalReview: 'more',
    licence: 'more',
    projectInfo: 'more',
  },
  phoneHeaderTools: ['export'],
})
