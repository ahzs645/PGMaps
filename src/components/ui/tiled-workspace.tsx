import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from 'react'
import { X } from 'lucide-react'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { Button } from '@/components/ui/button'
import { FullscreenButton, FullscreenPanel, useElementFullscreen } from '@/components/ui/fullscreen-panel'
import { PanelCorner } from '@/components/ui/panel-corner'
import { ResizableSplit } from '@/components/ui/resizable-split'
import { cn } from '@/lib/utils'
import {
  PanelWindowControls,
  PanelWindowProvider,
  PanelWindowSlot,
  usePanelWindows,
} from '@pgmaps/geo-toolkit/ui/panel-window-workspace'

/** One view in a column: a map, a chart, a summary. */
export interface TilePaneSpec<P extends string = string> {
  id: P
  /** Names the pane in its separator's label, "Resize plan and data". */
  label: string
  size?: number
  min?: number
  stackedHeight?: number | 'auto'
}

/** A column of panes, side by side with the other columns. */
export interface TileColumnSpec<P extends string = string> {
  id: string
  label: string
  /** The name its pane sizes are stored under; the column id when absent. */
  storageName?: string
  size?: number
  min?: number
  /**
   * `row` lays the column's panes side by side instead of one above the other. It may change while the
   * workspace is open, such as a map and its table that stack once a record needs the width: the panes
   * stay mounted. Store each arrangement's sizes apart (`storageKey`).
   */
  direction?: 'column' | 'row'
  panes: TilePaneSpec<P>[]
}

/** A named arrangement. Picking it always restores exactly `hidden`. */
export interface TilePreset<P extends string = string, L extends string = string> {
  id: L
  label: string
  /** The panes this preset has at all; the others are left out of their columns. All when absent. */
  panes?: readonly P[]
  hidden: readonly P[]
  /** The picker's thumbnail: one Tailwind cell class per drawn cell on a two-by-two grid. */
  thumbnail: readonly string[]
}

/** Everything a tool's tiled workspace is made of, kept apart from its contents. */
export interface TiledWorkspaceConfig<P extends string = string, L extends string = string> {
  /** Browser storage names: `pgmaps-<namespace>-panes`, `-panels` and `-saved-layouts`. */
  namespace: string
  /** The panel checklist, in order. */
  panes: readonly {
    id: P
    label: string
    /** Keep a new pane out of layouts saved before it existed. */
    optIn?: boolean
  }[]
  presets: readonly TilePreset<P, L>[]
  defaultPreset: L
}

/** Pane and corner sizes live under the preset id, or a saved layout's own id. */
export const tilePaneKey = (namespace: string, storageId: string, split: string) =>
  `pgmaps-${namespace}-panes:${storageId}:${split}`
export const tilePanelsKey = (namespace: string, storageId: string) => `pgmaps-${namespace}-panels:${storageId}`

export function findPreset<P extends string, L extends string>(config: TiledWorkspaceConfig<P, L>, id: string) {
  return config.presets.find((preset) => preset.id === id) ?? config.presets.find((p) => p.id === config.defaultPreset)!
}
/** The panes a preset has at all. */
export const presetPanes = <P extends string, L extends string>(config: TiledWorkspaceConfig<P, L>, preset: L) =>
  findPreset(config, preset).panes ?? config.panes.map((pane) => pane.id)

/** Whether the visible panels no longer match the preset; panes it does not have are ignored. */
export function tilePanelsEdited<P extends string, L extends string>(
  config: TiledWorkspaceConfig<P, L>,
  preset: L,
  hidden: readonly P[],
) {
  const relevant = presetPanes(config, preset)
  const expected = findPreset(config, preset).hidden
  const current = hidden.filter((id) => relevant.includes(id))
  return current.length !== expected.length || expected.some((id) => !current.includes(id))
}

/** Older layouts list hidden panes. Once a workspace has optional additions, record
 * the visible set so a later addition cannot silently rearrange an existing layout. */
export function serializeTilePanels<P extends string, L extends string>(
  config: TiledWorkspaceConfig<P, L>,
  hidden: readonly P[],
) {
  if (!config.panes.some((p) => p.optIn)) return JSON.stringify(hidden)
  return JSON.stringify({ visible: config.panes.map((p) => p.id).filter((id) => !hidden.includes(id)) })
}

export function parseTilePanels<P extends string, L extends string>(
  config: TiledWorkspaceConfig<P, L>,
  preset: L,
  stored: unknown,
): P[] {
  const visible = stored && typeof stored === 'object' && 'visible' in stored ? stored.visible : null
  const hidden = config.panes
    .filter((pane) => {
      if (Array.isArray(visible)) return !visible.includes(pane.id)
      if (Array.isArray(stored)) return pane.optIn || stored.includes(pane.id)
      return true
    })
    .map((pane) => pane.id)
  // Retain at least one usable view even if browser storage is edited.
  return presetPanes(config, preset).some((id) => !hidden.includes(id))
    ? hidden
    : [...findPreset(config, preset).hidden]
}

function readPanels<P extends string, L extends string>(
  config: TiledWorkspaceConfig<P, L>,
  storageId: string,
  preset: L,
): P[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(tilePanelsKey(config.namespace, storageId)) ?? 'null')
    return parseTilePanels(config, preset, stored)
  } catch {
    /* Use the preset. */
  }
  return [...findPreset(config, preset).hidden]
}

/**
 * The panels hidden in the current layout, remembered per layout on this device. Returns the hidden
 * list, a setter, and a way to select a preset as defined, dropping panels opened or closed in it.
 */
export function useTilePanels<P extends string, L extends string>(
  config: TiledWorkspaceConfig<P, L>,
  storageId: string,
  preset: L,
) {
  const [state, setState] = useState(() => ({ key: storageId, hidden: readPanels(config, storageId, preset) }))
  if (state.key !== storageId) setState({ key: storageId, hidden: readPanels(config, storageId, preset) })
  useEffect(() => {
    try {
      localStorage.setItem(tilePanelsKey(config.namespace, state.key), serializeTilePanels(config, state.hidden))
    } catch {
      /* Optional device preference. */
    }
  }, [config, state])
  return [
    state.hidden,
    (hidden: P[]) => setState({ key: storageId, hidden }),
    (next: L) => setState({ key: next, hidden: [...findPreset(config, next).hidden] }),
  ] as const
}

/** The view selected in a tile's heading. Keep it with the layout's pane sizes so
 * a named layout inherits the current choice and can change it independently. */
export function useTileView<V extends string>(
  namespace: string,
  storageId: string,
  pane: string,
  options: readonly { value: V }[],
  fallback: V,
) {
  const key = (id: string) => tilePaneKey(namespace, id, `view:${pane}`)
  const read = () => {
    try {
      const stored = localStorage.getItem(key(storageId))
      return options.find((option) => option.value === stored)?.value ?? fallback
    } catch {
      return fallback
    }
  }
  const [state, setState] = useState(() => ({ storageId, value: read() }))
  if (storageId !== state.storageId) setState({ storageId, value: read() })
  function choose(value: string, id = storageId) {
    const option = options.find((item) => item.value === value)
    if (!option) return
    setState({ storageId: id, value: option.value })
    try {
      localStorage.setItem(key(id), option.value)
    } catch {
      /* Keep the selection for this session. */
    }
  }
  return [state.value, choose] as const
}

/**
 * Columns of panes, every boundary draggable and keyboard-operable, each layout remembering its own
 * sizes. The tree has the same shape in every layout, so switching layouts, hiding a pane or focusing
 * one keeps a map in another pane mounted: hidden panes stay mounted while their neighbours take the
 * space. A column whose panes are all hidden gives its space to the others. `focusedPane` shows one
 * pane at a time, for phones. Pass the panes a preset leaves out by omitting them from `columns`.
 */
type TiledWorkspaceProps<P extends string> = {
  columns: TileColumnSpec<P>[]
  contents: Partial<Record<P, ReactNode>>
  hidden?: readonly P[]
  focusedPane?: P
  /** Let a single-pane host select a remaining view when its focused pane is detached. */
  onFocusedPaneChange?: (pane: P) => void
  /** Share a host-level panel registry whose controls live in its ribbon or header. */
  windowControls?: 'inline' | 'external'
  /** The browser key for one split's sizes: the columns (`'columns'`) or a column's `storageName`. */
  storageKey: (split: string) => string
  /**
   * Stack the panes at their `stackedHeight` where this media query fails, as a dashboard does on a
   * phone. By default the panes stay side by side at every width and `focusedPane` picks one.
   */
  splitQuery?: string
} & Omit<HTMLAttributes<HTMLDivElement>, 'hidden'>

export function TiledWorkspace<P extends string>(props: TiledWorkspaceProps<P>) {
  const external = usePanelWindows()
  if (props.windowControls && external) return <TiledWorkspaceContent {...props} />
  return (
    <PanelWindowProvider>
      <TiledWorkspaceContent {...props} windowControls="inline" />
    </PanelWindowProvider>
  )
}

function TiledWorkspaceContent<P extends string>({
  columns,
  contents,
  hidden = [],
  focusedPane,
  onFocusedPaneChange,
  windowControls,
  storageKey,
  splitQuery = '(min-width: 0px)',
  className,
  ...props
}: TiledWorkspaceProps<P>) {
  const { panels, pending } = usePanelWindows()!
  const { resolvedTheme } = useTheme()
  const previousDetached = useRef<readonly (string | null)[]>([])
  const detached = new Set(panels.map((panel) => panel.slot))
  const docked = columns
    .flatMap((column) => column.panes)
    .filter((pane) => !hidden.includes(pane.id) && !detached.has(pane.id))
  const effectiveFocus = focusedPane && (docked.find((pane) => pane.id === focusedPane)?.id ?? docked[0]?.id)
  useEffect(() => {
    const returned = previousDetached.current.find((id) => !panels.some((panel) => panel.slot === id))
    previousDetached.current = panels.map((panel) => panel.slot)
    const next = focusedPane && (docked.find((pane) => pane.id === returned)?.id ?? effectiveFocus)
    if (next && next !== focusedPane) onFocusedPaneChange?.(next)
  }, [panels, docked, effectiveFocus, focusedPane, onFocusedPaneChange])
  const isHidden = (id: P) => hidden.includes(id) || detached.has(id) || (!!effectiveFocus && effectiveFocus !== id)
  return (
    <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col', className)}>
      {windowControls !== 'external' && (panels.length > 0 || pending.length > 0) && (
        <div className="mb-1 flex shrink-0 justify-end">
          <PanelWindowControls
            className="h-7 text-xs"
            dialogOptions={{ theme: resolvedTheme === 'dark' ? 'dark' : 'light' }}
          />
        </div>
      )}
      <ResizableSplit
        {...props}
        direction="row"
        splitQuery={splitQuery}
        storageKey={storageKey('columns')}
        className="min-h-0 flex-1"
        data-focused-pane={effectiveFocus}
        panes={columns.map((column) => ({
          id: column.id,
          hidden: column.panes.every((pane) => isHidden(pane.id)),
          label: column.label,
          size: column.size,
          min: column.min,
          stackedHeight: 'auto' as const,
          content: (
            <ResizableSplit
              direction={column.direction ?? 'column'}
              splitQuery={splitQuery}
              storageKey={storageKey(column.storageName ?? column.id)}
              className="h-full"
              panes={column.panes.map((pane) => ({
                id: pane.id,
                hidden: isHidden(pane.id),
                label: pane.label,
                content: <PanelWindowSlot id={pane.id}>{contents[pane.id]}</PanelWindowSlot>,
                size: pane.size,
                min: pane.min,
                stackedHeight: pane.stackedHeight,
              }))}
            />
          ),
        }))}
      />
    </div>
  )
}

/**
 * A pane whose contents have a title bar of their own, such as the map table with `titleBar`, so that it has one line
 * and not two. `children` gets the full-screen button, to end that bar with.
 */
export function TileBarePane({ title, children }: { title: string; children: (button: ReactNode) => ReactNode }) {
  const { ref, fullscreen, toggle } = useElementFullscreen<HTMLElement>()
  return (
    <section
      ref={ref}
      aria-label={title}
      data-fullscreen={fullscreen || undefined}
      className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card [&[data-fullscreen]]:fixed [&[data-fullscreen]]:inset-0 [&[data-fullscreen]]:z-[1400] [&[data-fullscreen]]:h-dvh [&[data-fullscreen]]:rounded-none [&[data-fullscreen]]:bg-background"
    >
      {children(<FullscreenButton compact title={title.toLowerCase()} fullscreen={fullscreen} onClick={toggle} />)}
    </section>
  )
}

/** A pane's close button; the pane comes back from the layout picker's panel list. */
export function TilePaneClose({
  label,
  disabled,
  onClose,
  title = 'Close panel · restore in Screen presets & panels',
}: {
  /** "plan", "detail view": read as "Close plan panel". */
  label: string
  disabled?: boolean
  onClose: () => void
  /** The tooltip, for a pane whose close does something else, such as leaving a mode. */
  title?: string
}) {
  return (
    <Button
      size="icon-field"
      variant="ghost"
      aria-label={`Close ${label} panel`}
      disabled={disabled}
      title={title}
      onClick={onClose}
    >
      <X className="size-3.5" />
    </Button>
  )
}

/**
 * A pane's frame: the shared `FullscreenPanel` title bar with its actions and full-screen toggle, and
 * the dotted corner grip when `cornerKey` is set. `children` gets whether the pane is full screen (or
 * open in its own window). `window` opts into the shared *Open panel in a separate window or tab*
 * chooser, with what moving costs (`note`) or why it cannot move now (`unavailable`).
 */
export function TilePane({
  title,
  heading,
  aside,
  actions,
  loading,
  help,
  menuActions,
  cornerKey,
  cornerLabel,
  className,
  window: separate,
  children,
}: {
  title: string
  /** A few muted words before the actions: the unit, a count, a date. */
  aside?: ReactNode
  loading?: boolean
  /** What the pane shows and how it is worked out, behind its options button. */
  help?: ReactNode
  /** Downloads and other actions on the whole pane, in the same three-dots popover as `help`. */
  menuActions?: ComponentProps<typeof FullscreenPanel>['menuActions']
  /** A view picker can replace the visible title. The title still names the panel. */
  heading?: ReactNode
  actions?: ReactNode
  cornerKey?: string
  cornerLabel?: string
  className?: string
  window?: { note?: string; unavailable?: string } | null
  children: (fullscreen: boolean) => ReactNode
}) {
  return (
    <FullscreenPanel
      resizeHandle={cornerKey ? <PanelCorner storageKey={cornerKey} label={cornerLabel ?? title} /> : undefined}
      title={title}
      heading={heading}
      detachable={!!separate}
      detachNote={separate?.note}
      detachUnavailable={separate?.unavailable}
      compact
      loading={loading}
      help={help}
      menuActions={menuActions}
      className={cn('flex min-h-0 flex-1 flex-col', className)}
      actions={
        aside ? (
          <>
            <span className="min-w-0 truncate text-xs text-muted-foreground">{aside}</span>
            {actions}
          </>
        ) : (
          actions
        )
      }
    >
      {(fullscreen) => (
        // Full screen, the pane covers a phone's bottom sheet: the map's chrome stops reserving its height.
        <div
          className="contents"
          style={fullscreen ? ({ '--map-mobile-sheet-visible-height': '0px' } as CSSProperties) : undefined}
        >
          {children(fullscreen)}
        </div>
      )}
    </FullscreenPanel>
  )
}
