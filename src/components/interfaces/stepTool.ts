/**
 * A tool whose work is a few steps beside its views, on the shared interfaces: its commands, layout
 * file, screen presets and browser storage, described once. `StepWorkspace` draws it and
 * `StepToolGate` opens it. Guide: `docs/workspace-interfaces.md`, **Adding a tool**.
 */
import { LayoutPanelTop, LayoutTemplate, Maximize, PanelLeft, type LucideIcon } from 'lucide-react'
import type { TileColumnSpec, TiledWorkspaceConfig } from '@/components/ui/tiled-workspace'
import { interfacePreferences } from './interfacePreference'
import { loadLayoutCatalog } from './layoutCatalog'
import { layoutIconIds, type CommandDef, type HeaderGroup, type LayoutIcon, type WorkspaceKit } from './workspaceKit'
import {
  parseLayout,
  parseWorkspaceLayouts,
  resolveToolbar,
  type LayoutConfig,
  type LayoutVocabulary,
} from './workspaceLayoutSchema'

/** Commands every step tool has, run by `StepWorkspace` itself. `stepsTitle` names the sidebar: "Volume steps". */
export type SharedCommand = 'controls' | 'customizeRibbon' | 'chooseInterface' | 'fullscreen'
export const sharedCommands = (stepsTitle: string): Record<SharedCommand, CommandDef> => ({
  controls: { label: stepsTitle, icon: PanelLeft, description: 'Show or hide the sidebar with the steps.' },
  customizeRibbon: { label: 'Customize ribbon', icon: LayoutPanelTop, kind: 'pane' },
  chooseInterface: { label: 'Switch interface', icon: LayoutTemplate, kind: 'pane' },
  fullscreen: { label: 'Full screen', icon: Maximize },
})
/** The command that opens a step. It takes the step's id in the registry. */
export const stepCommand = (editor: string, label: string, icon: LucideIcon, description: string): CommandDef => ({
  label,
  icon,
  kind: 'editor',
  editor,
  description,
})
/** The commands a tool's page runs for itself: not the shared ones, nor those that open a step. */
export type OwnCommand<C extends string, E extends string> = Exclude<C, SharedCommand | E>
/** Widgets `StepWorkspace` draws for every tool. */
export type SharedWidget = 'projectInfo' | 'presets' | 'interfaceSwitch'

/** A step: a sidebar tab in Guided mode, a ribbon tab's settings in Ribbon. */
export interface ToolStep<E extends string> {
  id: E
  number: number
  label: string
  title: string
}

export interface StepToolSpec<
  C extends string,
  W extends string,
  E extends string,
  Pane extends string,
  Preset extends string,
> {
  /** Names the tool's browser storage (`pgmaps-<storage>-…`), its test ids and its saved panel sizes. Never rename it. */
  storage: string
  title: string
  /** The layout file in `public/`. */
  file: string
  /** The sidebar's name: "Volume steps". */
  stepsTitle: string
  /** A step's own command has the step's id (`kind: 'editor'`). */
  commands: Record<C, CommandDef> & Record<SharedCommand, CommandDef>
  /** The tool's own widgets and their captions. */
  widgets: Record<W, string>
  steps: readonly ToolStep<E>[]
  workspace: TiledWorkspaceConfig<Pane, Preset>
  columns: TileColumnSpec<Pane>[]
  /** What Guided mode is for, in the built-in layout used when the file cannot be read. */
  guided: string
  /** The header strip of an interface that names no tools. */
  headerTools: NoInfer<C | SharedCommand | W | SharedWidget>[]
  headerGroups?: Partial<Record<NoInfer<C | W | SharedWidget>, HeaderGroup>>
  phoneHeaderTools?: readonly NoInfer<C | W | SharedWidget>[]
}

export const GUIDED_NAME = 'Guided mode'

export function defineStepTool<
  C extends string,
  W extends string,
  E extends string,
  Pane extends string,
  Preset extends string,
>(spec: StepToolSpec<C, W, E, Pane, Preset>) {
  type Command = C | SharedCommand
  type Widget = W | SharedWidget
  const { storage, title, workspace } = spec
  const widgetLabels = {
    projectInfo: title,
    presets: 'Screen presets and panels',
    interfaceSwitch: 'Workspace interface',
    ...spec.widgets,
  } as Record<Widget, string>
  const vocabulary: LayoutVocabulary<LayoutIcon, Command, Widget, E, Preset> = {
    icons: layoutIconIds,
    commands: Object.keys(spec.commands) as Command[],
    widgets: Object.keys(widgetLabels) as Widget[],
    editors: spec.steps.map((step) => step.id),
    presets: [
      workspace.defaultPreset,
      ...workspace.presets.map((p) => p.id).filter((id) => id !== workspace.defaultPreset),
    ],
    collections: {},
    panels: workspace.panes.map((pane) => pane.id),
  }
  const parse = (value: unknown): LayoutConfig<LayoutIcon, Command, Widget, E, Preset>[] =>
    parseWorkspaceLayouts(value, vocabulary).map((layout) =>
      layout.toolbar ? { ...layout, toolbar: resolveToolbar(layout.toolbar, vocabulary) } : layout,
    )
  const recovery = parseLayout(
    { id: 'guided', name: GUIDED_NAME, description: spec.guided, icon: 'panels' },
    vocabulary,
  )
  const kit: WorkspaceKit = {
    storage,
    commands: spec.commands,
    widgetLabels,
    headerGroups: spec.headerGroups as Record<string, HeaderGroup> | undefined,
    phoneHeaderTools: spec.phoneHeaderTools,
  }
  return {
    ...spec,
    kit,
    parse,
    load: (signal: AbortSignal) =>
      loadLayoutCatalog({ file: spec.file, parse, recovery, recoveryName: GUIDED_NAME, signal }),
    /** Which interface opens, under `pgmaps-<storage>-interface`: Ribbon unless one was chosen. */
    preferences: interfacePreferences(storage, 'ribbon'),
  }
}

export type StepTool<
  C extends string,
  W extends string,
  E extends string,
  Pane extends string,
  Preset extends string,
> = ReturnType<typeof defineStepTool<C, W, E, Pane, Preset>>

/** The interfaces a tool's file offers and the one to open in, as `StepToolGate` hands them over. */
export interface OpenedInterface<L> {
  layouts: L[]
  initialInterface: L
  layoutsFallback: boolean
}
/** One tool's opened interfaces: `Opened<typeof VOLUME_TOOL>`. */
export type Opened<T extends { parse: (value: unknown) => unknown[] }> = OpenedInterface<ReturnType<T['parse']>[number]>
