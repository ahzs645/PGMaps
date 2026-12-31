import {
  Box,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Compass,
  FileText,
  Flag,
  CloudDownload,
  FolderPlus,
  Footprints,
  GitCompareArrows,
  Grid3x3,
  HelpCircle,
  ImagePlus,
  Images,
  Keyboard,
  Magnet,
  MapPin,
  Pencil,
  ListChecks,
  ScanLine,
  Sparkles,
  Waypoints,
} from 'lucide-react'
import { defineStepTool, sharedCommands, stepCommand, type OwnCommand } from '@/components/interfaces/stepTool'
import type { CommandDef } from '@/components/interfaces/workspaceKit'
import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

export type DeskStep = 'place' | 'compare' | 'about' | 'fix'

/** Every command, defined once; `public/photo-desk-layouts.json` arranges them. */
export const deskCommands = {
  ...sharedCommands('Photo form'),
  place: stepCommand('place', 'Place', MapPin, 'Where the photo was taken, its floor and the way it looks.'),
  compare: stepCommand('compare', 'Compare', GitCompareArrows, 'The photos most like it, and every photo of one spot.'),
  about: stepCommand('about', 'About it', FileText, 'What it shows, its building, who took it, and notes.'),
  fix: stepCommand(
    'fix',
    'Comments',
    Flag,
    'What is off in its match, marked on the picture or in words, and what was answered.',
  ),
  add: {
    label: 'Add photos',
    icon: ImagePlus,
    description:
      'Photos, an archive of them or a library file. They can also be dropped anywhere on the page, with whole folders. Those that are here already are left out.',
  },
  addFolder: {
    label: 'Add a folder',
    icon: FolderPlus,
    description: 'All photos of a folder, and of the folders in it.',
  },
  immich: {
    label: 'From Immich',
    icon: CloudDownload,
    description:
      'Photos of your own Immich, those taken on campus first. Those that are here already are marked, and the others can be brought in.',
  },
  previous: { label: 'Previous', icon: ChevronLeft, description: 'The photo before, as the table has them.' },
  next: {
    label: 'Next',
    icon: ChevronRight,
    description: 'Skips to the next photo of the table. This one stays as it was.',
  },
  save: { label: 'Save and next', icon: Check, description: 'Keeps the place, and goes on to the next photo.' },
  cannot: {
    label: 'Cannot be placed',
    icon: HelpCircle,
    altLabels: ['It can be placed'],
    description: 'Nobody can tell where it was taken. It leaves the list.',
  },
  numbers: {
    label: 'Building numbers',
    icon: Building2,
    description: 'Shows the number and name of each building on the map.',
  },
  edit: {
    label: 'Edit place',
    icon: Pencil,
    altLabels: ['Done editing'],
    description:
      'Lets the photo be moved and turned, on the map and beside the model. Until then nothing moves it, and a click on the map opens another photo.',
  },
  others: {
    label: 'Other photos',
    icon: Images,
    description: 'While one is placed, shows the others on the map too, to compare with one nearby.',
  },
  find: {
    label: 'Find its place',
    icon: Sparkles,
    altLabels: ['Stop looking'],
    description:
      'Compares the open photo with those that have a place, in this browser. What it finds shows beside the model, and is kept once you save it.',
  },
  findAll: {
    label: 'Find all on the list',
    icon: ListChecks,
    altLabels: ['Stop the list'],
    description:
      'The same for every photo in the table that has no match yet, some 7 to 40 seconds each. Those it finds are saved, and go to Changed, please look.',
  },
  beside: {
    label: 'Beside the model',
    icon: Columns2,
    description:
      'Shows the 3D model from the same place beside the photo, to compare the two and turn it until they agree.',
  },
  match: {
    label: 'Match to the model',
    icon: ScanLine,
    description: 'Finds its exact place and direction with the 3D model: a search, paired landmarks and fine controls.',
  },
  snap: {
    label: 'Snap to the lines',
    icon: Magnet,
    description:
      'Moves and turns the camera a little, until the lines of the model lie on the edges of the photo. It has to be about right before.',
  },
  points: {
    label: 'Matching points',
    icon: Waypoints,
    description:
      'The open photo beside another one, with lines between the things that are in both. The point under the pointer is enlarged from both.',
  },
  compass: {
    label: 'Compass of a spot',
    icon: Compass,
    description:
      'Click something in the photo or the model: the photos that show it are set round it by the side they were taken from.',
  },
  space: {
    label: 'Photos in 3D',
    icon: Box,
    description: 'Hangs the photos taken around the open one in the 3D campus, to go round them.',
  },
  walk: {
    label: 'Go along the walk',
    icon: Footprints,
    description:
      'Plays the photos of the walk one after another, on the map too, and marks those that nobody could have walked to in the time.',
  },
  matrix: {
    label: 'Walk matrix',
    icon: Grid3x3,
    description: 'The photos of the walk against each other: which share points, and where the walk breaks off.',
  },
  keys: { label: 'Hotkeys', icon: Keyboard, description: 'Shows the key of each command, and sets another one.' },
} satisfies Record<string, CommandDef>
export type DeskCommand = OwnCommand<keyof typeof deskCommands, DeskStep>

type Pane = 'photo' | 'map' | 'table'
const WORKSPACE: TiledWorkspaceConfig<Pane, 'all' | 'photo-map' | 'photo-table' | 'photo'> = {
  namespace: 'photo-desk',
  defaultPreset: 'all',
  panes: [
    { id: 'photo', label: 'Photo' },
    { id: 'map', label: 'Map' },
    { id: 'table', label: 'Table' },
  ],
  presets: [
    { id: 'all', label: 'Photo · map · table', hidden: [], thumbnail: ['row-span-2', '', ''] },
    { id: 'photo-map', label: 'Photo · map', hidden: ['table'], thumbnail: ['row-span-2', 'row-span-2'] },
    { id: 'photo-table', label: 'Photo · table', hidden: ['map'], thumbnail: ['row-span-2', 'row-span-2'] },
    { id: 'photo', label: 'Photo only', hidden: ['map', 'table'], thumbnail: ['col-span-2 row-span-2'] },
  ],
}
const COLUMNS: TileColumnSpec<Pane>[] = [
  { id: 'photo-column', label: 'photo', size: 1.9, min: 300, panes: [{ id: 'photo', label: 'photo', min: 220 }] },
  {
    id: 'side-column',
    label: 'map and table',
    size: 1,
    min: 280,
    panes: [
      { id: 'map', label: 'map', size: 1.3, min: 180 },
      { id: 'table', label: 'table', size: 1, min: 150 },
    ],
  },
]

/** The photo workplace on the shared interfaces (`pgmaps-photo-desk-…`). */
export const DESK_TOOL = defineStepTool({
  storage: 'photo-desk',
  title: 'Photo workplace',
  file: 'photo-desk-layouts.json',
  stepsTitle: 'Photo form',
  commands: deskCommands,
  widgets: { list: 'Photos to go through' },
  steps: [
    { id: 'place', number: 1, label: 'Place', title: 'Where it was taken' },
    { id: 'compare', number: 2, label: 'Compare', title: 'Photos like it' },
    { id: 'about', number: 3, label: 'About it', title: 'What is known of it' },
    { id: 'fix', number: 4, label: 'Comments', title: 'Comments on this photo' },
  ],
  workspace: WORKSPACE,
  columns: COLUMNS,
  guided: 'The form in the sidebar, beside the photo, the map and the table of photos.',
  headerTools: [
    'controls',
    'list',
    'add',
    'addFolder',
    'immich',
    'previous',
    'next',
    'save',
    'cannot',
    'numbers',
    'edit',
    'others',
    'find',
    'findAll',
    'beside',
    'match',
    'snap',
    'points',
    'compass',
    'space',
    'walk',
    'matrix',
    'keys',
    'presets',
    'interfaceSwitch',
    'fullscreen',
  ],
  headerGroups: {
    list: 'start',
    add: 'start',
    addFolder: 'start',
    immich: 'start',
    previous: 'start',
    next: 'start',
    save: 'start',
    cannot: 'start',
    numbers: 'view',
    edit: 'view',
    others: 'view',
    find: 'view',
    findAll: 'view',
    beside: 'view',
    match: 'view',
    snap: 'view',
    points: 'view',
    compass: 'view',
    space: 'view',
    walk: 'view',
    matrix: 'view',
    keys: 'more',
  },
  phoneHeaderTools: ['previous', 'next', 'save'],
})
