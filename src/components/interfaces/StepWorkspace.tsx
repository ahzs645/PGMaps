/**
 * The page of a tool made of steps beside its views, in whichever interface is open: the ribbon or
 * the header, the steps in the sidebar or a ribbon tab's task pane, and the views as resizable
 * panels, one at a time on a phone. Timber volume, the cutblock editor, THLB impact, fuel types and
 * Watershed ECA are drawn by it. A tool describes itself with `defineStepTool`, holds
 * `useStepWorkspace` and hands over its steps, views, command states and one handler.
 */
import { useEffect, useEffectEvent, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Maximize, Minimize, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { MapSectionLayout } from '@/components/layout/MapSectionLayout'
import type { MapTableController } from '@/components/map/useMapTable'
import { useElementFullscreen } from '@/components/ui/fullscreen-panel'
import { MapSidebarShell } from '@/components/ui/map-panels'
import { PanelCorner } from '@/components/ui/panel-corner'
import { StepMarker, type StepStatus } from '@/components/ui/step-section'
import { TabBar } from '@/components/ui/tab-bar'
import { TiledWorkspace, tilePaneKey, useTilePanels } from '@/components/ui/tiled-workspace'
import { TileLayoutPicker, readSavedTileLayouts, resolveTileLayout } from '@/components/ui/tile-layout-picker'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { cn } from '@/lib/utils'
import type { CommandPresentation } from './CommandButton'
import { CustomizeRibbonPane } from './CustomizeRibbonPane'
import { InterfaceChooser, InterfaceSwitch } from './InterfaceChooser'
import { RibbonPaneColumns, RibbonPaneHost, useNarrowTaskViews } from './RibbonTaskPane'
import { ThemeModeButton } from './ThemeModeButton'
import { WorkspaceHeader } from './WorkspaceHeader'
import type { WorkspaceNoticeValue } from './WorkspaceNotice'
import { WorkspaceTools } from './WorkspaceTools'
import { useRibbonPreferences } from './ribbonPreferences'
import {
  GUIDED_NAME,
  type Opened,
  type OwnCommand,
  type SharedCommand,
  type SharedWidget,
  type StepTool,
} from './stepTool'
import { useWorkflowPlacement } from './useWorkflowPlacement'
import { useWorkspaceLayout } from './useWorkspaceLayout'
import { workspaceFrameProps } from './workspaceFrame'
import type { CommandState } from './workspaceKit'

/** What the page holds about its own interface. `startStep` opens on that step, whichever interface is open. */
export function useStepWorkspace<
  C extends string,
  W extends string,
  E extends string,
  Pane extends string,
  Preset extends string,
>(
  tool: StepTool<C, W, E, Pane, Preset>,
  { layouts, initialInterface, layoutsFallback }: Opened<StepTool<C, W, E, Pane, Preset>>,
  startStep?: E,
) {
  const { workspace } = tool
  const firstPane = workspace.panes[0].id
  const layout = useWorkspaceLayout(initialInterface, {
    defaultPane: firstPane,
    storeInterface: tool.preferences.storeInterface,
  })
  const ribbon = useRibbonPreferences(layout.active)
  const placement = useWorkflowPlacement(layout.active, false, tool.steps[0].id, startStep)
  const [paneHost, setPaneHost] = useState<HTMLDivElement | null>(null)
  const [docked, setDocked] = useState(false)
  const narrowViews = useNarrowTaskViews(paneHost, docked)
  const phone = useMediaQuery('(max-width: 767px)')
  const [phonePane, setPhonePane] = useState<Pane>(firstPane)
  const step = placement.workflow as E
  const closeStep = () => {
    if (placement.inRibbon && !placement.folded) placement.toggleFold()
  }
  return {
    tool,
    layouts,
    layoutsFallback,
    layout,
    ribbon,
    placement,
    panes: { host: paneHost, setHost: setPaneHost, docked, setDocked },
    phone,
    /** One view at a time: a phone, or a task panel that left the views too little room. */
    singleView: phone || narrowViews,
    phonePane,
    /** The view a phone shows. */
    setPhonePane,
    /** The step that is open. */
    step,
    /** Open a step, or with `reveal: false` move to it and leave a closed panel closed. */
    showStep: (next: E, options?: { reveal?: boolean }) => {
      if (options?.reveal !== false) layout.setCollapsed(false)
      placement.selectWorkflow(next, options)
    },
    /** Close the open step's panel in the ribbon, where on a phone it sits over the views. */
    closeStep,
    /** Uncover the map on a phone. */
    clearView: () => {
      setPhonePane(firstPane)
      if (phone) closeStep()
    },
  }
}
type StepWorkspaceState<
  C extends string,
  W extends string,
  E extends string,
  Pane extends string,
  Preset extends string,
> = ReturnType<typeof useStepWorkspace<C, W, E, Pane, Preset>>

export function StepWorkspace<
  C extends string,
  W extends string,
  E extends string,
  Pane extends string,
  Preset extends string,
>({
  state,
  back,
  place,
  status,
  notice,
  widgets: toolWidgets,
  states: toolStates,
  presentations: toolPresentations,
  onCommand,
  steps,
  stepStatus,
  stepsLead,
  interlude,
  views,
  table,
  offer,
  sheet,
  children,
}: {
  state: StepWorkspaceState<C, W, E, Pane, Preset>
  /** The way back to the page the tool is listed on. */
  back: ReactNode
  /** What is open, beside the title: an area, a block, a basin. */
  place?: string
  /** One line on where the work stands. */
  status?: ReactNode
  notice?: WorkspaceNoticeValue | null
  widgets?: Partial<Record<W, ReactNode>>
  states?: Partial<Record<OwnCommand<C, E>, CommandState>>
  presentations?: Partial<Record<OwnCommand<C, E>, CommandPresentation>>
  /** Runs the tool's own commands. Steps and the shared ones are run here. */
  onCommand: (id: OwnCommand<C, E>) => void
  steps: Record<E, ReactNode>
  stepStatus?: Partial<Record<E, StepStatus>>
  /** Shown above every step. */
  stepsLead?: ReactNode
  /** A change under way that has to be kept or left first: it stands in for every step. */
  interlude?: ReactNode
  views: Record<Pane, ReactNode>
  table?: MapTableController
  /** `PlanBlockOffer`, above the views in every interface. */
  offer?: ReactNode
  /** Guided mode's phone sheet: moved to `snapTo` whenever `snapKey` changes. */
  sheet?: { snapTo: 'collapsed' | 'full'; snapKey: string }
  children?: ReactNode
}) {
  type Command = C | SharedCommand
  type Widget = W | SharedWidget
  const { tool, layouts, layout, ribbon, placement, panes, singleView, phonePane, step } = state
  const { workspace, storage } = tool
  const { active, collapsed, setCollapsed } = layout
  const { inRibbon, folded, groupName, editorHost, attachEditor } = placement
  const lower = tool.title.charAt(0).toLowerCase() + tool.title.slice(1)
  const { ref: rootRef, fullscreen, toggle: toggleFullscreen } = useElementFullscreen<HTMLDivElement>()
  const [choosing, setChoosing] = useState(false)
  const [customizing, setCustomizing] = useState(false)
  const [saved, setSaved] = useState(() => readSavedTileLayouts(workspace))
  const tiles = resolveTileLayout(workspace, layout.layoutSelection, saved)
  const [hidden, setHidden, restorePreset] = useTilePanels(workspace, tiles.storageId, tiles.base)
  const toolbar = ribbon.toolbar

  // What went well is said for a moment: on a phone the card sits over the step's last buttons.
  const said = notice?.tone === 'info' ? notice.text : null
  const forget = useEffectEvent(() => notice?.dismiss?.())
  useEffect(() => {
    if (!said) return
    const timer = setTimeout(() => forget(), 6000)
    return () => clearTimeout(timer)
  }, [said])

  function run(id: Command) {
    const { editor } = tool.commands[id]
    if (editor) return state.showStep(editor as E)
    if (id === 'controls') setCollapsed(!collapsed)
    else if (id === 'customizeRibbon') setCustomizing(true)
    else if (id === 'chooseInterface') setChoosing(true)
    else if (id === 'fullscreen') toggleFullscreen()
    else onCommand(id as OwnCommand<C, E>)
  }
  const editorStates = Object.fromEntries(
    (Object.keys(tool.commands) as Command[])
      .filter((id) => tool.commands[id].editor)
      .map((id) => [id, { pressed: tool.commands[id].editor === step }]),
  )
  const states = {
    controls: { pressed: !collapsed, hidden: inRibbon },
    customizeRibbon: { hidden: !toolbar },
    chooseInterface: { hidden: layouts.length < 2 },
    fullscreen: { label: fullscreen ? 'Exit full screen' : undefined, pressed: fullscreen },
    ...editorStates,
    ...toolStates,
  } as Partial<Record<Command, CommandState>>
  const presentations = {
    controls: {
      ariaLabel: `${collapsed ? 'Show' : 'Hide'} ${tool.stepsTitle.toLowerCase()}`,
      captionFrom: 'xl',
      shortLabel: 'Steps',
      expanded: !collapsed,
      icon: collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />,
    },
    fullscreen: {
      ariaLabel: `${fullscreen ? 'Exit full screen' : 'Full screen'} ${lower} workspace`,
      icon: fullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />,
    },
    ...toolPresentations,
  } as Partial<Record<Command, CommandPresentation>>
  const interfaceSwitch = <InterfaceSwitch current={active} state={states.chooseInterface} onRun={run} />
  const widgets = {
    projectInfo: (
      <div className="lp-project-field">
        <h1>{tool.title}</h1>
        <span className="truncate text-xs text-muted-foreground">{place ?? tool.title}</span>
      </div>
    ),
    presets:
      singleView || workspace.panes.length < 2 ? null : (
        <TileLayoutPicker
          config={workspace}
          selection={layout.layoutSelection}
          onSelect={(value, list = saved) => {
            const next = resolveTileLayout(workspace, value, list)
            layout.setLayoutSelection(value)
            if (!value.startsWith('saved:')) restorePreset(next.base)
          }}
          saved={saved}
          onSaved={setSaved}
          hiddenPanels={hidden}
          onHiddenPanels={setHidden}
          size={toolbar ? 'ribbon' : 'toolbar'}
          showButtonLabel={!!toolbar}
          selectLabel={`${tool.title} layout`}
          dialogTestId={`${storage}-layouts-dialog`}
        />
      ),
    interfaceSwitch,
    ...toolWidgets,
  } as Partial<Record<Widget, ReactNode>>

  const ribbonTools = toolbar && (
    <>
      <WorkspaceTools
        key={active.id}
        toolbar={toolbar}
        notice={notice}
        groupName={groupName}
        folded={folded}
        onToggleFold={placement.toggleFold}
        minimized={placement.minimized}
        onToggleMinimized={placement.toggleMinimized}
        onGroupChange={placement.selectGroup}
        onReorderTabs={(labels) => ribbon.reorderTabs(labels)}
        editorsAvailable
        editorHost={editorHost}
        editorMount={inRibbon ? attachEditor : undefined}
        disabled={false}
        states={states}
        leading={toolbar.dock === 'top' && back}
        narrowMenu={toolbar.dock === 'top' ? ['chooseInterface'] : undefined}
        switcher={
          toolbar.dock === 'top' && (
            <>
              {interfaceSwitch}
              <ThemeModeButton />
            </>
          )
        }
        widgets={widgets}
        onCommand={run}
      />
      {customizing && ribbon.defaults && (
        <CustomizeRibbonPane
          toolbar={toolbar}
          defaults={ribbon.defaults}
          states={states}
          currentTab={groupName}
          onClose={() => setCustomizing(false)}
          onApply={(draft) => {
            ribbon.save(draft)
            setCustomizing(false)
          }}
        />
      )}
    </>
  )
  const sideGuide = toolbar?.dock === 'side'
  const header = (
    <div className="px-3">
      <WorkspaceHeader
        title={tool.title}
        back={back}
        place={place}
        status={status}
        notice={notice}
        tools={active.headerTools ?? tool.headerTools}
        widgets={widgets}
        states={states}
        presentations={presentations}
        onCommand={run}
      />
    </div>
  )
  const stepPanels = (
    <MapSidebarShell
      title={tool.stepsTitle}
      headerClassName="sr-only"
      density="compact"
      // In the ribbon's task pane the pane is the card.
      className={inRibbon ? 'border-0 shadow-none' : undefined}
      data-testid={`${storage}-steps`}
    >
      <div hidden={inRibbon} className="sticky top-0 z-10 border-b border-border bg-background/95 p-1.5 backdrop-blur">
        <TabBar
          label={tool.stepsTitle}
          stretch
          stacked
          idPrefix={`${storage}-steps`}
          value={step}
          onChange={(value) => placement.selectWorkflow(value as E)}
          activeClassName="font-semibold"
          options={tool.steps.map((s) => ({
            value: s.id as string,
            label: s.label,
            marker: (
              <StepMarker
                step={s.number}
                status={s.id === step ? 'current' : (stepStatus?.[s.id] ?? 'todo')}
                className="h-4 w-4 text-3xs"
              />
            ),
          }))}
          getTabProps={(option) => ({ title: tool.steps.find((s) => s.id === option.value)?.title })}
        />
      </div>
      {stepsLead}
      {interlude ??
        tool.steps.map((s) => (
          <section key={s.id} hidden={step !== s.id} aria-label={s.title} data-tool-step={s.id}>
            {steps[s.id]}
          </section>
        ))}
    </MapSidebarShell>
  )
  const body = (
    <MapSectionLayout
      className="bg-transparent"
      sidebar={inRibbon ? null : <div className="contents" ref={attachEditor} />}
      disableSidebar={inRibbon}
      showDesktopSidebar={!collapsed}
      onToggleDesktopSidebar={() => setCollapsed(!collapsed)}
      desktopSidebarWidth={390}
      mobileInitialSheetState="full"
      mobileSnapTo={sheet?.snapTo ?? 'full'}
      mobileSnapKey={sheet?.snapKey ?? 'steps'}
      mobilePeekTitle={tool.title}
      table={table}
    >
      <div
        className="lp-canvas-body flex h-full min-h-0 flex-col gap-2 p-2 md:pt-0"
        data-testid={`${storage}-workspace`}
      >
        {singleView && workspace.panes.length > 1 && (
          <TabBar
            label="Visible view"
            value={phonePane}
            onChange={(value) => state.setPhonePane(value as Pane)}
            options={workspace.panes.map((pane) => ({ value: pane.id, label: pane.label }))}
            stretch
          />
        )}
        <div className="flex min-h-0 flex-1">
          <TiledWorkspace
            columns={tool.columns}
            hidden={singleView ? [] : hidden}
            focusedPane={singleView ? phonePane : undefined}
            storageKey={(split) => tilePaneKey(workspace.namespace, tiles.storageId, split)}
            contents={views}
          />
        </div>
      </div>
    </MapSectionLayout>
  )
  return (
    <RibbonPaneHost.Provider value={{ slot: panes.host, docked: panes.docked, onDockChange: panes.setDocked }}>
      <div
        ref={rootRef}
        {...workspaceFrameProps(active)}
        data-fullscreen={fullscreen || undefined}
        data-testid={`${storage}-interface`}
        className={cn(
          'lp-workspace relative flex h-full min-h-0 flex-col gap-2 overflow-hidden pt-1.5',
          toolbar && !sideGuide && 'max-md:!pt-[calc(env(safe-area-inset-top)+var(--app-navbar-offset,4rem))]',
          '[&[data-fullscreen]]:fixed [&[data-fullscreen]]:inset-0 [&[data-fullscreen]]:z-menu [&[data-fullscreen]]:h-dvh [&[data-fullscreen]]:bg-background',
        )}
      >
        {toolbar && !sideGuide ? ribbonTools : header}
        {offer}
        {state.layoutsFallback && (
          <p role="status" className="shrink-0 truncate px-3 text-2xs text-warning">
            Workspace layouts could not be loaded: using the built-in {GUIDED_NAME}.
          </p>
        )}
        {choosing && (
          <InterfaceChooser
            layouts={layouts}
            current={active}
            onCancel={() => setChoosing(false)}
            onChoose={(next) => {
              setChoosing(false)
              setCustomizing(false)
              layout.selectLayout(next)
            }}
          />
        )}
        {children}
        <div className={sideGuide ? 'lp-guided-frame' : 'lp-canvas-frame'}>
          {sideGuide && (
            <div className={active.panelFrame?.resizeCorners ? 'lp-guide-window' : 'contents'}>
              {ribbonTools}
              {active.panelFrame?.resizeCorners && (
                <PanelCorner
                  storageKey={tilePaneKey(workspace.namespace, 'interface', 'guide-corner')}
                  label={`${lower} guide`}
                />
              )}
            </div>
          )}
          <RibbonPaneColumns
            viewsLabel={`${lower} views`}
            docked={panes.docked}
            storageKey={tilePaneKey(workspace.namespace, 'interface', `task-column:${active.id}`)}
            slotRef={panes.setHost}
          >
            <div className="flex h-full min-h-0 min-w-0 flex-1">{body}</div>
          </RibbonPaneColumns>
        </div>
        {createPortal(stepPanels, editorHost)}
      </div>
    </RibbonPaneHost.Provider>
  )
}
