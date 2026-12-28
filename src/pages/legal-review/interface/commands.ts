import {
  BookOpenText,
  Download,
  Eye,
  FilePlus2,
  FileStack,
  FlaskConical,
  FolderOpen,
  LayoutPanelTop,
  LayoutTemplate,
  ListChecks,
  Map as MapIcon,
  Maximize,
  PanelLeft,
  PenLine,
  Route,
  Scale,
  SquareDashed,
  Upload,
  Waves,
  type LucideIcon,
} from 'lucide-react'
import type { CommandDef } from '@/components/interfaces/workspaceKit'

/**
 * The tool's three steps, each a workflow editor: a sidebar tab in Guided mode, a ribbon tab's task pane in Ribbon.
 * The second keeps the id `review` (layout files and stored preferences name it) and holds the selected case's
 * evidence; the review itself is the workspace's main pane, in view at every step.
 */
export const REVIEW_EDITORS = ['cases', 'review', 'releases'] as const
export type ReviewEditor = (typeof REVIEW_EDITORS)[number]

export const REVIEW_STEPS: { id: ReviewEditor; number: number; label: string; title: string }[] = [
  { id: 'cases', number: 1, label: 'Cases', title: 'What is reviewed: blocks, crossings, views, roads' },
  { id: 'review', number: 2, label: 'Evidence', title: 'What the selected case’s answers rest on: the map, plans' },
  { id: 'releases', number: 3, label: 'Releases', title: 'Which law each case is read against, and its dates' },
]

const editor = (label: string, icon: LucideIcon, id: ReviewEditor, description: string): CommandDef => ({
  label,
  icon,
  kind: 'editor',
  editor: id,
  description,
})

/**
 * Every command the legal review tool offers, defined once. Its layouts (`public/legal-review-layouts.json`) arrange
 * these IDs; the page supplies one handler and one state per ID. `controls`, `open`, `export`, `chooseInterface`,
 * `customizeRibbon` and `fullscreen` mean what they mean in the road designer, visual quality and the block planner.
 * Each command has its own icon (`layouts.test.ts`).
 */
export const reviewCommands = {
  controls: { label: 'Review steps', icon: PanelLeft, description: 'Show or hide the sidebar with the review steps.' },
  newReview: {
    label: 'New review',
    icon: FilePlus2,
    description: 'Start an empty review. It replaces the review on this device; save a copy first to keep it.',
  },
  open: {
    label: 'Open a review',
    icon: FolderOpen,
    description: 'Open a legal review file saved by this tool.',
  },
  export: {
    label: 'Save & export',
    icon: Download,
    description: 'Save the review file, the reproducible record of every case, or one case for the rules workbench.',
  },
  scenarios: {
    label: 'Example scenarios',
    icon: FlaskConical,
    description:
      'Add an example case: public back-test cases on their own dates, a date check, or a worked block, crossing, view or road. The legal rules workbench loads the same scenarios.',
  },
  cases: editor('Cases', FileStack, 'cases', 'Add, import, name and choose the cases reviewed.'),
  review: editor(
    'Evidence',
    Scale,
    'review',
    'What the selected case’s answers rest on: its ground read, site evidence and the plans mapped over it.',
  ),
  releases: editor('Releases', ListChecks, 'releases', 'The releases each case reads, their windows and dates.'),
  addBlock: {
    label: 'Add block',
    icon: SquareDashed,
    description: 'Add a block case, reviewed against the block releases (land status, FPPR, permits, orders).',
  },
  addCrossing: {
    label: 'Add crossing',
    icon: Waves,
    description:
      'Add a stream crossing case, reviewed against the Water Sustainability Act and the FPPR’s crossing rules.',
  },
  addView: {
    label: 'Add view',
    icon: Eye,
    description: 'Add a view case, reviewed against the visual quality objective orders.',
  },
  addRoad: {
    label: 'Add road',
    icon: Route,
    description: 'Add a road case, reviewed against the FPPR’s road rules.',
  },
  drawBlock: {
    label: 'Draw block',
    icon: PenLine,
    altLabels: ['Finish block', 'Cancel block'],
    description:
      'Draw a block on the map; it becomes a new block case. Click corners; click the first, double-click or press Finish block to finish. Before three corners the button cancels.',
  },
  importShapes: {
    label: 'Import shapes',
    icon: Upload,
    description: 'Add one case a feature from a GeoJSON file of WGS84 shapes, in the scope chosen in Cases.',
  },
  fitAll: { label: 'Fit to cases', icon: MapIcon, description: 'Zoom the map to every case with a shape.' },
  openWorkbench: {
    label: 'Rules workbench',
    icon: BookOpenText,
    description: 'Open the legal rules workbench: install releases, read the law coverage, reopen a case record.',
  },
  customizeRibbon: { label: 'Customize ribbon', icon: LayoutPanelTop, kind: 'pane' },
  chooseInterface: { label: 'Switch interface', icon: LayoutTemplate, kind: 'pane' },
  fullscreen: { label: 'Full screen', icon: Maximize },
} satisfies Record<string, CommandDef>

export type ReviewCommand = keyof typeof reviewCommands
export const reviewCommandIds = Object.keys(reviewCommands) as ReviewCommand[]
