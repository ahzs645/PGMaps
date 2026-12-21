import { interfacePreferences } from '@/components/interfaces/interfacePreference'
import { loadLayoutCatalog } from '@/components/interfaces/layoutCatalog'
import { layoutIconIds, type LayoutIcon, type WorkspaceKit } from '@/components/interfaces/workspaceKit'
import {
  parseLayout,
  parseWorkspaceLayouts,
  resolveToolbar,
  type LayoutConfig,
  type LayoutVocabulary,
} from '@/components/interfaces/workspaceLayoutSchema'
import { REVIEW_WORKSPACE, type ReviewPreset } from '../workspace'
import { REVIEW_EDITORS, reviewCommandIds, reviewCommands, type ReviewCommand, type ReviewEditor } from './commands'

/** Controls a layout can place beside commands. The page renders each once; layouts only place them. */
export const reviewWidgets = ['projectInfo', 'casePicker', 'scopePicker', 'presets', 'interfaceSwitch'] as const
export type ReviewWidget = (typeof reviewWidgets)[number]

export const reviewWidgetLabels: Record<ReviewWidget, string> = {
  projectInfo: 'Review name',
  casePicker: 'Case',
  scopePicker: 'Scope of new cases',
  presets: 'Screen presets and panels',
  interfaceSwitch: 'Workspace interface',
}

export const reviewVocabulary: LayoutVocabulary<LayoutIcon, ReviewCommand, ReviewWidget, ReviewEditor, ReviewPreset> = {
  icons: layoutIconIds,
  commands: reviewCommandIds,
  widgets: reviewWidgets,
  editors: REVIEW_EDITORS,
  presets: [
    REVIEW_WORKSPACE.defaultPreset,
    ...REVIEW_WORKSPACE.presets.map((p) => p.id).filter((id) => id !== REVIEW_WORKSPACE.defaultPreset),
  ],
  collections: {},
  panels: REVIEW_WORKSPACE.panes.map((pane) => pane.id),
}

export type ReviewInterface = LayoutConfig<LayoutIcon, ReviewCommand, ReviewWidget, ReviewEditor, ReviewPreset>

export const parseReviewLayouts = (value: unknown) =>
  parseWorkspaceLayouts(value, reviewVocabulary).map((layout) =>
    layout.toolbar ? { ...layout, toolbar: resolveToolbar(layout.toolbar, reviewVocabulary) } : layout,
  )

export const GUIDED_INTERFACE_NAME = 'Guided mode'
const recovery = parseLayout(
  {
    id: 'guided',
    name: GUIDED_INTERFACE_NAME,
    description: 'Work through the cases, their questions and their releases in the sidebar beside the map.',
    icon: 'panels',
  },
  reviewVocabulary,
)

export const loadReviewLayouts = (signal: AbortSignal) =>
  loadLayoutCatalog({
    file: 'legal-review-layouts.json',
    parse: parseReviewLayouts,
    recovery,
    recoveryName: GUIDED_INTERFACE_NAME,
    signal,
  })

/** Which interface opens, under `pgmaps-legal-review-interface`; Ribbon by default, as in road design. */
export const reviewInterfaces = interfacePreferences('legal-review', 'ribbon')

export const DEFAULT_REVIEW_HEADER_TOOLS: (ReviewCommand | ReviewWidget)[] = [
  'controls',
  'casePicker',
  'presets',
  'open',
  'scenarios',
  'export',
  'interfaceSwitch',
  'fullscreen',
]

/** The legal review tool's interface kit, with its own browser storage (`pgmaps-legal-review-…`). */
export const REVIEW_KIT: WorkspaceKit = {
  storage: 'legal-review',
  commands: reviewCommands,
  widgetLabels: reviewWidgetLabels,
  headerGroups: {
    casePicker: 'view',
    scopePicker: 'view',
    newReview: 'file',
    scenarios: 'file',
    openWorkbench: 'more',
    projectInfo: 'more',
  },
  phoneHeaderTools: ['presets', 'export'],
}
