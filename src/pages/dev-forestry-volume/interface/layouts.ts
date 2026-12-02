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
import { VOLUME_WORKSPACE, type VolumePreset } from '../workspace'
import { VOLUME_EDITORS, volumeCommandIds, volumeCommands, type VolumeCommand, type VolumeEditor } from './commands'

/** Controls a layout can place beside commands. The page renders each once; layouts only place them. */
export const volumeWidgets = ['projectInfo', 'areaPicker', 'utilizationPicker', 'presets', 'interfaceSwitch'] as const
export type VolumeWidget = (typeof volumeWidgets)[number]

export const volumeWidgetLabels: Record<VolumeWidget, string> = {
  projectInfo: 'Timber volume',
  areaPicker: 'Area',
  utilizationPicker: 'Utilization',
  presets: 'Screen presets and panels',
  interfaceSwitch: 'Workspace interface',
}

export const volumeVocabulary: LayoutVocabulary<LayoutIcon, VolumeCommand, VolumeWidget, VolumeEditor, VolumePreset> = {
  icons: layoutIconIds,
  commands: volumeCommandIds,
  widgets: volumeWidgets,
  editors: VOLUME_EDITORS,
  presets: [
    VOLUME_WORKSPACE.defaultPreset,
    ...VOLUME_WORKSPACE.presets.map((p) => p.id).filter((id) => id !== VOLUME_WORKSPACE.defaultPreset),
  ],
  collections: {},
  panels: VOLUME_WORKSPACE.panes.map((pane) => pane.id),
}

export type VolumeInterface = LayoutConfig<LayoutIcon, VolumeCommand, VolumeWidget, VolumeEditor, VolumePreset>

export const parseVolumeLayouts = (value: unknown) =>
  parseWorkspaceLayouts(value, volumeVocabulary).map((layout) =>
    layout.toolbar ? { ...layout, toolbar: resolveToolbar(layout.toolbar, volumeVocabulary) } : layout,
  )

export const GUIDED_INTERFACE_NAME = 'Guided mode'
const recovery = parseLayout(
  {
    id: 'guided',
    name: GUIDED_INTERFACE_NAME,
    description: 'Choose an area, see what can estimate its volume, and compare the estimates in the sidebar.',
    icon: 'panels',
  },
  volumeVocabulary,
)

export const loadVolumeLayouts = (signal: AbortSignal) =>
  loadLayoutCatalog({
    file: 'timber-volume-layouts.json',
    parse: parseVolumeLayouts,
    recovery,
    recoveryName: GUIDED_INTERFACE_NAME,
    signal,
  })

/** Which interface opens, under `pgmaps-timber-volume-interface`; Ribbon by default, as road design. */
export const volumeInterfaces = interfacePreferences('timber-volume', 'ribbon')

export const DEFAULT_VOLUME_HEADER_TOOLS: (VolumeCommand | VolumeWidget)[] = [
  'controls',
  'areaPicker',
  'presets',
  'importFiles',
  'heatMap',
  'export',
  'interfaceSwitch',
  'fullscreen',
]

/** The timber volume tool's interface kit, with its own browser storage (`pgmaps-timber-volume-…`). */
export const VOLUME_KIT: WorkspaceKit = {
  storage: 'timber-volume',
  commands: volumeCommands,
  widgetLabels: volumeWidgetLabels,
  headerGroups: {
    areaPicker: 'view',
    utilizationPicker: 'view',
    importFiles: 'file',
    heatMap: 'view',
    projectInfo: 'more',
  },
  phoneHeaderTools: ['presets', 'export'],
}
