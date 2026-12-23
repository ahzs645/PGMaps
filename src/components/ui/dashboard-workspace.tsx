import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type Ref,
} from 'react'
import { createPortal } from 'react-dom'
import { PanelPortalProvider } from '@pgmaps/geo-toolkit/ui/panel-portal'
import { cn } from '@/lib/utils'
import { FullscreenButton, useElementFullscreen } from './fullscreen-panel'
import { ResizableSplit, type ResizablePane } from './resizable-split'
import { TileLayoutPicker, readSavedTileLayouts, resolveTileLayout } from './tile-layout-picker'
import {
  TiledWorkspace,
  tilePaneKey,
  useTilePanels,
  type TileColumnSpec,
  type TiledWorkspaceConfig,
} from './tiled-workspace'

/** From this width a dashboard fills the window; below it the panes stack and the page scrolls. */
export const DASHBOARD_QUERY = '(min-width: 1024px)'

/**
 * A dashboard's page: as tall as the window on a desktop, so its panes share the screen and nothing
 * scrolls but a list inside its own pane, and a stacked page on a phone. `lg:min-h-*` in `className`
 * is the height under which a short window scrolls rather than squeezing the panes.
 */
export function DashboardFrame({
  frameRef,
  fullscreen,
  className,
  children,
  ...props
}: {
  frameRef?: Ref<HTMLDivElement>
  fullscreen?: boolean
} & HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      ref={frameRef}
      data-fullscreen={fullscreen || undefined}
      className={cn(
        'flex min-h-full flex-col gap-3 bg-muted/40 pgmaps-toolbar-inset pb-3 pt-[var(--pgmaps-toolbar-top)] md:pt-3 lg:h-full lg:min-h-[560px] [&[data-fullscreen]]:fixed [&[data-fullscreen]]:inset-0 [&[data-fullscreen]]:z-[1400] [&[data-fullscreen]]:h-dvh [&[data-fullscreen]]:min-h-0 [&[data-fullscreen]]:overflow-y-auto [&[data-fullscreen]]:bg-background [&[data-fullscreen]]:pt-3',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}

const ToolbarSlot = createContext<{
  slot: HTMLElement | null
  frame: HTMLElement | null
  setWidth?: (width: number | undefined) => void
}>({ slot: null, frame: null })

/** Dialogs opened while the dashboard is full screen belong inside it. */
export const useDashboardFrame = () => useContext(ToolbarSlot).frame

/**
 * A dashboard with several views: the view tabs and the current view's controls share one header
 * card, and each view fills the rest. A view puts its controls in the header with `DashboardActions`.
 */
export function TabbedDashboard({
  title,
  tabs,
  aside,
  children,
}: {
  /** Names the page: its hidden heading and the full screen button. */
  title: string
  tabs: ReactNode
  /** Shown at the end of the header in every view, such as the source and its date. */
  aside?: ReactNode
  children: ReactNode
}) {
  const { ref, fullscreen, toggle } = useElementFullscreen<HTMLDivElement>()
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [frame, setFrame] = useState<HTMLElement | null>(null)
  const [width, setWidth] = useState<number>()
  const header = useCallback((node: HTMLElement | null) => setFrame(node?.parentElement ?? null), [])
  return (
    <DashboardFrame frameRef={ref} fullscreen={fullscreen}>
      {/* Full screen covers the page, so its dropdowns' lists open inside it. */}
      <PanelPortalProvider value={fullscreen ? frame : null}>
        <h1 className="sr-only">{title}</h1>
        <header
          ref={header}
          className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card px-2 py-1.5"
        >
          <div className="min-w-0 max-w-full">{tabs}</div>
          <div
            className="flex min-w-0 flex-1 basis-80 flex-wrap items-center justify-end gap-2"
            style={width ? { flexBasis: width } : undefined}
          >
            <div ref={setSlot} className="contents" />
            {aside}
            <FullscreenButton compact title="dashboard" fullscreen={fullscreen} onClick={toggle} />
          </div>
        </header>
        <ToolbarSlot.Provider value={{ slot, frame: fullscreen ? frame : null, setWidth }}>
          {children}
        </ToolbarSlot.Provider>
      </PanelPortalProvider>
    </DashboardFrame>
  )
}

/** Controls of the view on screen, drawn in the header of its `TabbedDashboard`. Render it only while the view shows. */
export function DashboardActions({
  width,
  children,
}: {
  /**
   * The pixels these controls need for one line. Where the tabs leave less, the controls take a row
   * of their own under the tabs instead of wrapping beside them.
   */
  width?: number
  children: ReactNode
}) {
  const { slot, setWidth } = useContext(ToolbarSlot)
  useLayoutEffect(() => {
    setWidth?.(width)
    return () => setWidth?.(undefined)
  }, [setWidth, width])
  return slot && createPortal(children, slot)
}

/** One view of a `TabbedDashboard`, filling what the header leaves. */
export function DashboardPanel({ hidden, className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      role="tabpanel"
      hidden={hidden}
      className={cn('min-h-0 min-w-0 flex-col gap-3 lg:flex-1', hidden ? 'hidden' : 'flex', className)}
      {...props}
    />
  )
}

/** The chosen preset or saved layout of a dashboard, its hidden panes and the picker for them. */
export function useDashboardLayout<P extends string, L extends string>(config: TiledWorkspaceConfig<P, L>) {
  const selectionKey = `pgmaps-${config.namespace}-layout`
  const [saved, setSaved] = useState(() => readSavedTileLayouts(config))
  const [selection, setSelection] = useState(() => {
    try {
      return localStorage.getItem(selectionKey) ?? config.defaultPreset
    } catch {
      return config.defaultPreset as string
    }
  })
  const layout = resolveTileLayout(config, selection, saved)
  const [hidden, setHidden, restore] = useTilePanels(config, layout.storageId, layout.base)
  const select = (next: string, choices = saved) => {
    const target = resolveTileLayout(config, next, choices)
    // A preset opens as drawn; a saved layout keeps its own panels.
    if (!next.startsWith('saved:')) restore(target.base)
    setSelection(target.selection)
    try {
      localStorage.setItem(selectionKey, target.selection)
    } catch {
      /* The choice lasts for this visit. */
    }
  }
  return {
    preset: layout.base,
    storageId: layout.storageId,
    hidden,
    setHidden,
    select,
    /** Hide one pane, or bring it back. */
    toggle: (id: P) => setHidden(hidden.includes(id) ? hidden.filter((pane) => pane !== id) : [...hidden, id]),
    storageKey: (split: string) => tilePaneKey(config.namespace, layout.storageId, split),
    saved,
    setSaved,
  }
}
export type DashboardLayout<P extends string, L extends string> = ReturnType<typeof useDashboardLayout<P, L>>

/** The road tool's preset and panel picker for a dashboard, for its header. Desktop only: a phone stacks every pane. */
export function DashboardLayoutPicker<P extends string, L extends string>({
  config,
  layout,
  label,
}: {
  config: TiledWorkspaceConfig<P, L>
  layout: DashboardLayout<P, L>
  /** The dropdown's accessible name, "Production dashboard layout". */
  label: string
}) {
  const frame = useDashboardFrame()
  return (
    <span className="hidden items-center gap-1 lg:inline-flex">
      <TileLayoutPicker
        size="toolbar"
        compact={config.presets.length < 2}
        config={config}
        selection={layout.storageId === layout.preset ? layout.preset : `saved:${layout.storageId.slice(6)}`}
        onSelect={layout.select}
        saved={layout.saved}
        onSaved={layout.setSaved}
        hiddenPanels={layout.hidden}
        onHiddenPanels={layout.setHidden}
        portalContainer={frame}
        selectLabel={label}
      />
    </span>
  )
}

/**
 * The road tool's tiled workspace as a dashboard: columns of resizable panes that fill the screen on
 * a desktop and stack at each pane's `stackedHeight` on a phone. `alsoHidden` leaves out panes the
 * view has nothing for yet (a record before one is chosen) without changing the person's layout.
 */
export function DashboardWorkspace<P extends string, L extends string>({
  columns,
  contents,
  layout,
  alsoHidden = [],
  storageSuffix = '',
}: {
  columns: TileColumnSpec<P>[]
  contents: Partial<Record<P, ReactNode>>
  layout: DashboardLayout<P, L>
  alsoHidden?: readonly P[]
  /** Keep separate pane sizes for an arrangement that shares this layout. */
  storageSuffix?: string
}) {
  return (
    <TiledWorkspace
      splitQuery={DASHBOARD_QUERY}
      className="lg:min-h-0"
      columns={columns}
      contents={contents}
      hidden={[...layout.hidden, ...alsoHidden.filter((id) => !layout.hidden.includes(id))]}
      storageKey={(split) => layout.storageKey(split + storageSuffix)}
    />
  )
}

/**
 * Panes side by side inside one pane of a `DashboardWorkspace`, such as two charts under a wide one.
 * Their sizes are kept with the layout's, and hiding one gives the other its space. The pane that
 * holds the row takes `stackedHeight: 'auto'`: on a phone each pane here has its own height.
 */
export function DashboardRow<P extends string, L extends string>({
  id,
  layout,
  panes,
}: {
  /** Names the row's stored sizes. */
  id: string
  layout: DashboardLayout<P, L>
  panes: (ResizablePane & { id: P })[]
}) {
  return (
    <ResizableSplit
      direction="row"
      splitQuery={DASHBOARD_QUERY}
      storageKey={layout.storageKey(id)}
      className="min-h-0 flex-1"
      panes={panes.map((pane) => ({ ...pane, hidden: pane.hidden || layout.hidden.includes(pane.id) }))}
    />
  )
}
