import {
  DoorOpen,
  Download,
  FileJson,
  FileSpreadsheet,
  Footprints,
  Lock,
  Magnet,
  MapPinned,
  MapPinPlus,
  PenLine,
  Printer,
  Redo2,
  Save,
  Spline,
  Undo2,
  Upload,
  Users,
} from 'lucide-react'
import { defineStepTool, sharedCommands, stepCommand, type OwnCommand } from '@/components/interfaces/stepTool'
import type { CommandDef } from '@/components/interfaces/workspaceKit'
import type { EditorStep } from './steps'
import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

/** Every command, defined once; `public/campus-editor-layouts.json` arranges them. */
export const editorCommands = {
  ...sharedCommands('Editing steps'),
  paths: stepCommand('paths', 'Paths', Spline, 'Move, add, close and remove the walks outdoors.'),
  doors: stepCommand('doors', 'Doors', DoorOpen, 'The entrances where a path goes inside.'),
  offices: stepCommand(
    'offices',
    'Offices',
    Users,
    'Organizations, their rooms, names, hours, links, logos and order.',
  ),
  places: stepCommand('places', 'Places', MapPinned, 'Washrooms, first aid, pay stations and other things to find.'),
  access: stepCommand(
    'access',
    'Access',
    Lock,
    'When doors lock, blocked areas, lifts out of service and hallway links.',
  ),
  walk: stepCommand('walk', 'Try a walk', Footprints, 'Directions with your changes, outdoors and in.'),
  drawPath: { label: 'Draw a path', icon: PenLine, description: 'Tap each point on the map, then Finish.' },
  snap: {
    label: 'Snap',
    icon: Magnet,
    description: 'Points let go near another path join it. On a door, they connect the path to it.',
  },
  addPlace: { label: 'Add a place', icon: MapPinPlus, description: 'Choose what it is, then tap the map.' },
  undo: { label: 'Undo', icon: Undo2 },
  redo: { label: 'Redo', icon: Redo2 },
  save: { label: 'Save to project', icon: Save, description: 'Writes the file in this checkout.' },
  open: {
    label: 'Import',
    icon: Upload,
    description:
      'A file downloaded here. For offices, also a spreadsheet. For paths, also lines from GeoJSON, KML, KMZ or a zipped shapefile.',
  },
  export: { label: 'Download', icon: Download, description: 'The file to add to the map for everyone.' },
  exportShapes: { label: 'Export GeoJSON', icon: FileJson, description: 'The paths, for other map programs.' },
  exportTable: {
    label: 'Spreadsheet',
    icon: FileSpreadsheet,
    description: 'The offices as a CSV file. Import it again to see what it changes before it is applied.',
  },
  floorPlans: { label: 'Floor plans', icon: Printer, description: 'The floors to print, as a PDF or SVG.' },
} satisfies Record<string, CommandDef>
export type EditorCommand = OwnCommand<keyof typeof editorCommands, EditorStep>

type Pane = 'map' | 'changes'
const WORKSPACE: TiledWorkspaceConfig<Pane, 'map' | 'map-changes'> = {
  namespace: 'campus-editor',
  defaultPreset: 'map',
  panes: [
    { id: 'map', label: 'Campus map' },
    { id: 'changes', label: 'Changes' },
  ],
  presets: [
    { id: 'map', label: 'Map only', hidden: ['changes'], thumbnail: ['col-span-2 row-span-2'] },
    { id: 'map-changes', label: 'Map · changes', hidden: [], thumbnail: ['row-span-2', 'row-span-2'] },
  ],
}
const COLUMNS: TileColumnSpec<Pane>[] = [
  { id: 'map-column', label: 'map', size: 2.4, min: 320, panes: [{ id: 'map', label: 'map', min: 220 }] },
  { id: 'changes-column', label: 'changes', size: 1, min: 260, panes: [{ id: 'changes', label: 'changes', min: 160 }] },
]

/** The campus map's editor on the shared interfaces (`pgmaps-campus-editor-…`). */
export const EDITOR_TOOL = defineStepTool({
  storage: 'campus-editor',
  title: 'Edit campus map',
  file: 'campus-editor-layouts.json',
  stepsTitle: 'Editing steps',
  commands: editorCommands,
  widgets: {},
  steps: [
    { id: 'paths', number: 1, label: 'Paths', title: 'Walks outdoors' },
    { id: 'doors', number: 2, label: 'Doors', title: 'Where the paths go inside' },
    { id: 'offices', number: 3, label: 'Offices', title: 'Organizations and their rooms' },
    { id: 'places', number: 4, label: 'Places', title: 'Things to find on a floor or outdoors' },
    { id: 'access', number: 5, label: 'Access', title: 'Doors, blocked areas and lifts' },
    { id: 'walk', number: 6, label: 'Try a walk', title: 'Directions with your changes' },
  ],
  workspace: WORKSPACE,
  columns: COLUMNS,
  guided: 'Edit the paths, doors, offices, places and access in the sidebar beside the map, then try a walk.',
  headerTools: [
    'controls',
    'undo',
    'redo',
    'drawPath',
    'snap',
    'addPlace',
    'presets',
    'save',
    'open',
    'export',
    'exportTable',
    'floorPlans',
    'interfaceSwitch',
    'fullscreen',
  ],
  headerGroups: {
    drawPath: 'start',
    snap: 'start',
    addPlace: 'start',
    save: 'file',
    exportShapes: 'more',
    exportTable: 'more',
    floorPlans: 'more',
  },
  phoneHeaderTools: ['undo', 'drawPath'],
})
