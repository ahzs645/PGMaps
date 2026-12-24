import {
  DoorOpen,
  Download,
  FileDiff,
  FileJson,
  FileSpreadsheet,
  Footprints,
  Image,
  Keyboard,
  Layers,
  ListChecks,
  Lock,
  Magnet,
  Map as MapIcon,
  MapPinned,
  MapPinPlus,
  PenLine,
  Printer,
  Redo2,
  Save,
  Search,
  Shapes,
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
  plan: stepCommand(
    'plan',
    'Campus plan',
    MapIcon,
    'What the maps of the campus plan show, and what each building is for.',
  ),
  logos: stepCommand('logos', 'Logos', Image, 'Each logo’s picture, and how it looks in lists and on the map.'),
  walk: stepCommand('walk', 'Try a walk', Footprints, 'Directions with your changes, outdoors and in.'),
  drawPath: { label: 'Draw a path', icon: PenLine, description: 'Tap each point on the map, then Finish.' },
  snap: {
    label: 'Snap',
    icon: Magnet,
    description: 'Points let go near another path join it. On a door, they connect the path to it.',
  },
  addPlace: { label: 'Add a place', icon: MapPinPlus, description: 'Choose what it is, then tap the map.' },
  addToPlan: { label: 'Add to the plan', icon: Shapes, description: 'Choose a kind, then draw it on the map.' },
  undo: { label: 'Undo', icon: Undo2 },
  redo: { label: 'Redo', icon: Redo2 },
  save: { label: 'Save to project', icon: Save, description: 'Writes the file in this checkout.' },
  open: {
    label: 'Import',
    icon: Upload,
    description:
      'A file downloaded here. For offices, also a spreadsheet. For logos, also a picture. For paths, also lines from GeoJSON, KML, KMZ or a zipped shapefile.',
  },
  export: { label: 'Download', icon: Download, description: 'The file to add to the map for everyone.' },
  exportShapes: { label: 'Export GeoJSON', icon: FileJson, description: 'The paths, for other map programs.' },
  exportPlanChanges: {
    label: 'Export changes',
    icon: FileDiff,
    description: 'Only what you changed in the campus plan, as GeoJSON. Import it to go on from it elsewhere.',
  },
  exportTable: {
    label: 'Spreadsheet',
    icon: FileSpreadsheet,
    description: 'The offices as a CSV file. Import it again to see what it changes before it is applied.',
  },
  findOnMap: {
    label: 'Find on the map',
    icon: Search,
    description: 'Rooms, offices, people, places, paths, doors, blocked areas, lifts and stairs in one search.',
  },
  checkMap: {
    label: 'Check the map',
    icon: ListChecks,
    description: 'Lists what may need fixing in every step, with a way to each.',
  },
  layers: { label: 'Layers', icon: Layers, description: 'What the editor shows on the map, and how see-through.' },
  shortcuts: { label: 'Keyboard shortcuts', icon: Keyboard, description: 'Every key of the editor and the map.' },
  floorPlans: {
    label: 'Floor plans',
    icon: Printer,
    description: 'The campus and its floors to print, as a PDF, PNG or SVG.',
  },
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
    { id: 'plan', number: 6, label: 'Campus plan', title: 'What the maps of the plan show' },
    { id: 'logos', number: 7, label: 'Logos', title: 'Pictures at each size' },
    { id: 'walk', number: 8, label: 'Try a walk', title: 'Directions with your changes' },
  ],
  workspace: WORKSPACE,
  columns: COLUMNS,
  guided:
    'Edit the paths, doors, offices, places, access, campus plan and logos in the sidebar beside the map, then try a walk.',
  headerTools: [
    'controls',
    'undo',
    'redo',
    'drawPath',
    'snap',
    'addPlace',
    'addToPlan',
    'findOnMap',
    'checkMap',
    'layers',
    'presets',
    'save',
    'open',
    'export',
    'exportTable',
    'exportPlanChanges',
    'floorPlans',
    'shortcuts',
    'interfaceSwitch',
    'fullscreen',
  ],
  headerGroups: {
    drawPath: 'start',
    snap: 'start',
    addPlace: 'start',
    addToPlan: 'start',
    findOnMap: 'start',
    checkMap: 'start',
    layers: 'start',
    save: 'file',
    exportShapes: 'more',
    exportTable: 'more',
    exportPlanChanges: 'more',
    floorPlans: 'more',
    shortcuts: 'more',
  },
  phoneHeaderTools: ['undo', 'drawPath', 'findOnMap'],
})
