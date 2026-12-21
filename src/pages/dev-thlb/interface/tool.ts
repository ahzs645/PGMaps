import { FlaskConical, Layers, Play, SlidersHorizontal, Square } from 'lucide-react'
import { defineStepTool, sharedCommands, stepCommand, type OwnCommand } from '@/components/interfaces/stepTool'
import type { CommandDef } from '@/components/interfaces/workspaceKit'
import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

export type ThlbStep = 'inputs' | 'settings'
/** Every command, defined once; `public/thlb-layouts.json` arranges them. Each has its own icon (`forestryTools.test.ts`). */
export const thlbCommands = {
  ...sharedCommands('Analysis steps'),
  inputs: stepCommand('inputs', 'Inputs', Layers, 'Assessment areas, THLB data and the optional layers.'),
  settings: stepCommand('settings', 'Assumptions', SlidersHorizontal, 'Mature age and how impact is measured.'),
  run: {
    label: 'Run analysis',
    icon: Play,
    altLabels: ['Run again'],
    description: 'Measure the harvestable hectares inside the areas.',
  },
  cancelRun: { label: 'Cancel run', icon: Square },
  example: {
    label: 'Try the example',
    icon: FlaskConical,
    altLabels: ['Use my files'],
    description: 'Made-up areas and land base, to see what the tool gives.',
  },
} satisfies Record<string, CommandDef>
export type ThlbCommand = OwnCommand<keyof typeof thlbCommands, ThlbStep>

const WORKSPACE: TiledWorkspaceConfig<'map' | 'results', 'map-results' | 'map' | 'results'> = {
  namespace: 'thlb',
  defaultPreset: 'map-results',
  panes: [
    { id: 'map', label: 'Assessment map' },
    { id: 'results', label: 'Results' },
  ],
  presets: [
    { id: 'map-results', label: 'Map · results', hidden: [], thumbnail: ['row-span-2', 'row-span-2'] },
    { id: 'map', label: 'Map only', hidden: ['results'], thumbnail: ['col-span-2 row-span-2'] },
    { id: 'results', label: 'Results only', hidden: ['map'], thumbnail: ['col-span-2 row-span-2'] },
  ],
}
const COLUMNS: TileColumnSpec<'map' | 'results'>[] = [
  { id: 'map-column', label: 'map', size: 1.4, min: 280, panes: [{ id: 'map', label: 'map', min: 220 }] },
  {
    id: 'results-column',
    label: 'results',
    size: 1,
    min: 300,
    panes: [{ id: 'results', label: 'results', min: 160 }],
  },
]

/** THLB impact on the shared interfaces (`pgmaps-thlb-…`). */
export const THLB_TOOL = defineStepTool({
  storage: 'thlb',
  title: 'THLB impact',
  file: 'thlb-layouts.json',
  stepsTitle: 'Analysis steps',
  commands: thlbCommands,
  widgets: { measure: 'Impact measure' },
  steps: [
    { id: 'inputs', number: 1, label: 'Inputs', title: 'Assessment areas and THLB data' },
    { id: 'settings', number: 2, label: 'Assumptions', title: 'Mature age and impact measure' },
  ],
  workspace: WORKSPACE,
  columns: COLUMNS,
  guided: 'Add areas and THLB data, set the assumptions and run, in the sidebar.',
  headerTools: ['controls', 'presets', 'run', 'interfaceSwitch', 'fullscreen'],
  headerGroups: { run: 'edit', measure: 'view', projectInfo: 'more' },
  phoneHeaderTools: ['run'],
})
