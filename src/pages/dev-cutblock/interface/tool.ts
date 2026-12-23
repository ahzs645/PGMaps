import {
  Check,
  Download,
  Navigation,
  Eye,
  FilePlus2,
  FileUp,
  FolderOpen,
  Layers,
  ListChecks,
  LocateFixed,
  Pencil,
  PenLine,
  Redo2,
  Route,
  Save,
  Scissors,
  Send,
  Shapes,
  Spline,
  SquarePen,
  Undo2,
  X,
} from 'lucide-react'
import { defineStepTool, sharedCommands, stepCommand, type OwnCommand } from '@/components/interfaces/stepTool'
import type { CommandDef } from '@/components/interfaces/workspaceKit'
import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

export type CutblockStep = 'files' | 'blocks' | 'units' | 'review'
const STEPS: { id: CutblockStep; number: number; label: string; title: string }[] = [
  { id: 'files', number: 1, label: 'Files', title: 'Project files, imports and BC examples' },
  { id: 'blocks', number: 2, label: 'Blocks', title: 'Draw, reshape, split and merge blocks' },
  { id: 'units', number: 3, label: 'Units', title: 'Standards units from roads' },
  { id: 'review', number: 4, label: 'Review', title: 'Check, export and send the blocks' },
]
/** Every command, defined once; `public/cutblock-layouts.json` arranges them. Each has its own icon (`forestryTools.test.ts`). */
export const cutblockCommands = {
  ...sharedCommands('Block steps'),
  files: stepCommand('files', 'Files', FolderOpen, 'Project files, imports and BC examples.'),
  blocks: stepCommand('blocks', 'Blocks', Shapes, 'Draw, reshape, split and merge blocks.'),
  units: stepCommand('units', 'Units', Scissors, 'Permanent access and productive ground, from roads.'),
  review: stepCommand('review', 'Review', ListChecks, 'Check, export and send the blocks.'),
  undo: { label: 'Undo', icon: Undo2 },
  redo: { label: 'Redo', icon: Redo2 },
  newProject: { label: 'New project', icon: FilePlus2, description: 'Undo brings the previous one back.' },
  openProject: { label: 'Open project', icon: SquarePen, description: 'Open a saved cutblock project file.' },
  saveProject: { label: 'Save project', icon: Save, description: 'Download the whole project as a file.' },
  importLayer: {
    label: 'Import file',
    icon: FileUp,
    description: 'GeoJSON or a zipped shapefile with its projection, into the layer chosen beside it.',
  },
  drawBlock: { label: 'Draw block', icon: PenLine, description: 'Click corners on the map. Double-click to finish.' },
  reshape: { label: 'Reshape', icon: Spline, description: 'Move, add or remove corners of the active block.' },
  drawLine: { label: 'Draw temporary line', icon: Pencil, description: 'A line to split or build blocks with.' },
  drawRoad: { label: 'Draw road', icon: Route, description: 'A centreline to buffer into permanent access.' },
  finish: { label: 'Finish', icon: Check, description: 'End the sketch.' },
  cancel: { label: 'Cancel', icon: X, description: 'Leave the current change without keeping it.' },
  fitBlock: { label: 'Fit to block', icon: LocateFixed, description: 'Zoom the map to the active block.' },
  previewUnits: { label: 'Preview units', icon: Eye, description: 'See the units before they are applied.' },
  schedule: { label: 'Schedule block', icon: Send, description: 'Choose a harvest year for the active block.' },
  exportBlocks: { label: 'Save blocks', icon: Download, description: 'The blocks as WGS84 GeoJSON.' },
  exportGpx: { label: 'Save for GPS', icon: Navigation, description: 'Boundaries and roads as GPX.' },
  exportUnits: { label: 'Save units', icon: Layers, description: 'The standards units as WGS84 GeoJSON.' },
} satisfies Record<string, CommandDef>
export type CutblockCommand = OwnCommand<keyof typeof cutblockCommands, CutblockStep>

const WORKSPACE: TiledWorkspaceConfig<'map', 'map'> = {
  namespace: 'cutblocks',
  defaultPreset: 'map',
  panes: [{ id: 'map', label: 'Block map' }],
  presets: [{ id: 'map', label: 'Map', hidden: [], thumbnail: ['col-span-2 row-span-2'] }],
}
const COLUMNS: TileColumnSpec<'map'>[] = [
  { id: 'map-column', label: 'map', panes: [{ id: 'map', label: 'map', min: 220 }] },
]

/** The cutblock editor and standards unit builder on the shared interfaces (`pgmaps-cutblocks-…`). */
export const CUTBLOCK_TOOL = defineStepTool({
  storage: 'cutblocks',
  title: 'Cutblock editor',
  file: 'cutblock-layouts.json',
  stepsTitle: 'Block steps',
  commands: cutblockCommands,
  widgets: { blockPicker: 'Active block', importRole: 'Import into' },
  steps: STEPS,
  workspace: WORKSPACE,
  columns: COLUMNS,
  guided: 'Draw or import blocks, build units and review them in the sidebar.',
  headerTools: [
    'controls',
    'undo',
    'redo',
    'blockPicker',
    'importLayer',
    'saveProject',
    'interfaceSwitch',
    'fullscreen',
  ],
  headerGroups: { blockPicker: 'view', importLayer: 'file', saveProject: 'file', projectInfo: 'more' },
  phoneHeaderTools: ['undo', 'saveProject'],
})
