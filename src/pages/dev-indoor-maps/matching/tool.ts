import {
  Blend,
  Check,
  ListChecks,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Grid2x2Check,
  Images,
  MapPinned,
  Projector,
  ScanLine,
  Search,
  SlidersHorizontal,
  Spline,
  Waypoints,
} from 'lucide-react'
import { defineStepTool, sharedCommands, stepCommand, type OwnCommand } from '@/components/interfaces/stepTool'
import type { CommandDef } from '@/components/interfaces/workspaceKit'
import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'

export type MatchStep = 'photos' | 'match' | 'camera'

/** Every command, defined once; `public/photo-match-layouts.json` arranges them. */
export const matchCommands = {
  ...sharedCommands('Matching steps'),
  photos: stepCommand('photos', 'Photos', Images, 'The photos to match, and those taken around the open one.'),
  match: stepCommand('match', 'Match', ScanLine, 'Finds the camera on the model, and checks that the two agree.'),
  camera: stepCommand('camera', 'Camera', SlidersHorizontal, 'Direction, tilt, lens and height, in small steps.'),
  previous: { label: 'Previous', icon: ChevronLeft, description: 'The photo before this one.' },
  next: { label: 'Next', icon: ChevronRight, description: 'The photo after this one.' },
  search: {
    label: 'Search here',
    icon: Search,
    description: 'Looks for the view near the camera’s place, by the outline of the building.',
  },
  landmarks: {
    label: 'Match landmarks',
    icon: Waypoints,
    description: 'Pair points of the photo with the same points on the model. The most exact way.',
  },
  refine: {
    label: 'Refine with edges',
    icon: Spline,
    description: 'Turns the camera a little until the model’s edges are on those of the photo.',
  },
  checked: {
    label: 'I checked it',
    icon: Check,
    description: 'A person looked, and the photo and the model agree.',
  },
  project: {
    label: 'Project onto walls',
    icon: Projector,
    description: 'Lays the photo on the campus model, once its camera is checked.',
  },
  others: {
    label: 'Match the others',
    icon: Blend,
    description: 'Works out the cameras of the photos that overlap this one, once it is checked.',
  },
  windows: {
    label: 'Compare windows',
    icon: Grid2x2Check,
    description: 'Compares the windows of the photos with those of the model.',
  },
  save: {
    label: 'Save to the photo map',
    icon: MapPinned,
    description: 'Keeps the camera of each photo on the photo map.',
  },
  beside: {
    label: 'Beside the model',
    icon: Columns2,
    description: 'Opens the photo in the photo workplace, with the 3D model beside it.',
  },
  desk: { label: 'All photos', icon: ListChecks, description: 'Opens the photo workplace with its lists.' },
} satisfies Record<string, CommandDef>
export type MatchCommand = OwnCommand<keyof typeof matchCommands, MatchStep>

export type MatchPane = 'photo' | 'plan'
const WORKSPACE: TiledWorkspaceConfig<MatchPane, 'both' | 'photo' | 'plan'> = {
  namespace: 'photo-match',
  defaultPreset: 'both',
  panes: [
    { id: 'photo', label: 'Photo and model' },
    { id: 'plan', label: 'Campus model' },
  ],
  presets: [
    { id: 'both', label: 'Photo · campus', hidden: [], thumbnail: ['row-span-2', 'row-span-2'] },
    { id: 'photo', label: 'Photo only', hidden: ['plan'], thumbnail: ['col-span-2 row-span-2'] },
    { id: 'plan', label: 'Campus only', hidden: ['photo'], thumbnail: ['col-span-2 row-span-2'] },
  ],
}
const COLUMNS: TileColumnSpec<MatchPane>[] = [
  { id: 'photo-column', label: 'photo', size: 1.9, min: 320, panes: [{ id: 'photo', label: 'photo', min: 240 }] },
  { id: 'plan-column', label: 'campus', size: 1, min: 280, panes: [{ id: 'plan', label: 'campus', min: 200 }] },
]

/** Matching a photo to the model, on the shared interfaces (`pgmaps-photo-match-…`). */
export const MATCH_TOOL = defineStepTool({
  storage: 'photo-match',
  title: 'Photo matching',
  file: 'photo-match-layouts.json',
  stepsTitle: 'Matching steps',
  commands: matchCommands,
  widgets: { photo: 'Photo to match' },
  steps: [
    { id: 'photos', number: 1, label: 'Photos', title: 'The photos to match' },
    { id: 'match', number: 2, label: 'Match', title: 'Find and check the camera' },
    { id: 'camera', number: 3, label: 'Camera', title: 'Adjust the camera by hand' },
  ],
  workspace: WORKSPACE,
  columns: COLUMNS,
  guided: 'The steps in the sidebar, beside the photo and the campus model.',
  headerTools: [
    'controls',
    'photo',
    'previous',
    'next',
    'search',
    'landmarks',
    'refine',
    'checked',
    'save',
    'beside',
    'desk',
    'project',
    'others',
    'windows',
    'presets',
    'interfaceSwitch',
    'fullscreen',
  ],
  headerGroups: {
    photo: 'start',
    previous: 'start',
    next: 'start',
    search: 'start',
    landmarks: 'start',
    refine: 'start',
    checked: 'start',
    save: 'start',
    beside: 'view',
    desk: 'view',
    project: 'more',
    others: 'more',
    windows: 'more',
  },
  phoneHeaderTools: ['previous', 'next', 'save'],
})
