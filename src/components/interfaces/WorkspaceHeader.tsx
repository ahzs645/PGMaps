import { Fragment, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { CommandButton, type CommandPresentation } from './CommandButton'
import {
  DEFAULT_HEADER_GROUPS,
  isCommandIn,
  resolveCommandIn,
  useWorkspaceKit,
  type CommandState,
  type HeaderGroup,
} from './workspaceKit'
import { ChevronRight, Ellipsis } from 'lucide-react'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
import { controlSlots } from '@/components/ui/mapControlOverflow'
import { useElementSize } from '@/hooks/useElementSize'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { WorkspaceNoticeCard, WorkspaceNoticeLine, type WorkspaceNoticeValue } from './WorkspaceNotice'
import './workspaceHeader.css'

/**
 * Where a tool sits from the tablet width up comes from the kit (`DEFAULT_HEADER_GROUPS`, then the
 * kit's `headerGroups`). The project line ends with the `file` group; the toolbar strip holds
 * `panel`, `edit`, `view` and `start` from its left edge, the save `state` with the notices in its
 * middle and `workspace` at its right. A tool not listed (a field, a widget a layout adds) joins
 * the strip after `start`, in a group of its own.
 */
const STRIP_GROUPS: readonly HeaderGroup[] = ['panel', 'edit', 'view', 'start', 'more']

/** The phone's one line keeps these as buttons, in this order, unless the kit names its own. */
const PHONE_HEADER_TOOLS: readonly string[] = ['presets', 'detachedPanels', 'controls', 'export']

interface WorkspaceHeaderProps<C extends string, W extends string> {
  /** The brand has its own column beside both lines from the tablet width up. */
  brand?: ReactNode
  /**
   * The tool's name. From the tablet width up it is the heading, after `back`; on a phone it is
   * only announced, because the site's menu floats over the header's start and stands in for the
   * way back and the name, and the name with `place` and `status` is at the top of More. A tool
   * inside the site gives `title`; one with a brand of its own gives `heading` instead.
   */
  title?: string
  /** The way back out of the tool, before `title` from the tablet width up. */
  back?: ReactNode
  /** What the tool has open (a plan's unit, an area, a site), after `title`; on a phone, in More. */
  place?: string | null | false
  /** The way back and the project's name, drawn by the tool; on a phone, the brand that stands in for them. */
  heading?: ReactNode
  /**
   * Where the work stands when nothing is being reported, in the toolbar strip's free middle (a
   * text is set in the strip's quiet type). Hidden on a phone, where `projectInfo` carries it.
   */
  status?: ReactNode
  /**
   * What the workspace reports about the last thing it did. It takes the strip's message area
   * from the tablet width up and joins the notification stack on a phone, so it is seen there too.
   */
  notice?: WorkspaceNoticeValue | null
  /** The notice's test id, on its line and on its card alike; its Undo is `<id>-undo`. */
  noticeTestId?: string
  /** Warnings about the project that earn header space (terrain basis, incomplete sections), before the file buttons. */
  flags?: ReactNode
  /**
   * The next step of the project line's path, after a chevron (the road switcher). Kept on the
   * header's line: a row of its own would fold the charts' legends.
   */
  crumb?: ReactNode
  help?: ReactNode
  /** Project name and save feedback inside the phone's More panel. */
  projectInfo?: ReactNode
  tools: readonly (C | W)[]
  widgets: Partial<Record<W, ReactNode>>
  states: Partial<Record<C, CommandState>>
  presentations: Partial<Record<C, CommandPresentation>>
  disabled?: boolean
  onCommand: (id: C) => void
}

/**
 * A header bar renderer. It owns no commands: labels and icons come from the registry, behaviour
 * and state from the workspace, and widgets are the same nodes the ribbon places.
 *
 * From the tablet width up it is two lines beside the brand. The project line reads as a path:
 * the way back, the project's name, then the item being viewed; it ends with the project's
 * warnings and the file buttons, the one filled button among them. Under it one toolbar strip
 * holds every other tool in groups, so a dozen buttons read as four, with the notices and the
 * save line in the room between them. A phone, and any short screen, keeps its single icon row
 * (`ONE_LINE_HEADER_QUERY`).
 */
export function WorkspaceHeader<C extends string, W extends string>(props: WorkspaceHeaderProps<C, W>) {
  return useOneLineHeader() ? <PhoneHeader {...props} /> : <DesktopHeader {...props} />
}

/**
 * When the header is the phone's one line: below the tablet width, and on a short screen of any
 * width (a phone on its side, a window dragged short), where the two lines and the site's bar took
 * a third of the height and left a map 70 px tall.
 */
export const ONE_LINE_HEADER_QUERY = '(max-width: 767px), (max-height: 480px)'

/** Whether the header is in its one-line form; a tool's own `heading` reads it to match. */
export function useOneLineHeader() {
  return useMediaQuery(ONE_LINE_HEADER_QUERY)
}

/** A text status is set in the strip's quiet type; anything else is drawn as given. */
function statusNode(status: ReactNode) {
  return typeof status === 'string' ? (
    <span className="truncate text-2xs text-muted-foreground" title={status}>
      {status}
    </span>
  ) : (
    status
  )
}

function DesktopHeader<C extends string, W extends string>({
  brand,
  title,
  back,
  place,
  heading,
  status,
  notice,
  noticeTestId,
  flags,
  crumb,
  help,
  tools,
  widgets,
  states,
  presentations,
  disabled,
  onCommand,
}: WorkspaceHeaderProps<C, W>) {
  type T = C | W
  const kit = useWorkspaceKit()
  const isWorkspaceCommand = (tool: T): tool is C => isCommandIn(kit.commands, tool)
  const widgetOf = (tool: T) => widgets[tool as W]
  const groupOf = (tool: string) => kit.headerGroups?.[tool] ?? DEFAULT_HEADER_GROUPS[tool] ?? 'more'
  // A hidden command or an absent widget takes no place, so a group of them draws no divider.
  const present = (tool: T) =>
    isWorkspaceCommand(tool) ? !resolveCommandIn(kit.commands, tool, states[tool]).hidden : Boolean(widgetOf(tool))
  const inGroup = (group: HeaderGroup) => tools.filter((tool) => groupOf(tool) === group && present(tool))
  const render = (tool: T) =>
    isWorkspaceCommand(tool) ? (
      <CommandButton
        key={tool}
        id={tool}
        surface="toolbar"
        state={states[tool]}
        disabled={disabled}
        presentation={presentations[tool]}
        onRun={onCommand}
      />
    ) : (
      <Fragment key={tool}>{widgetOf(tool)}</Fragment>
    )
  const file = inGroup('file')
  const workspace = inGroup('workspace')
  const shownCrumb =
    crumb ??
    (title !== undefined && place && (
      <span className="min-w-0 truncate text-sm text-muted-foreground" title={place}>
        {place}
      </span>
    ))
  return (
    <header className="road-workspace-header" data-testid="road-workspace-header" data-lines="2">
      {/* The brand has its column to itself, across both lines: nothing sits under it. */}
      {brand && <div className="road-workspace-brand">{brand}</div>}
      <div className="road-header-project">
        {heading ??
          (title !== undefined && (
            <div className="road-workspace-heading flex min-w-0 items-center gap-1">
              {back}
              <h1 className="truncate text-sm font-semibold">{title}</h1>
            </div>
          ))}
        {shownCrumb && (
          <>
            <ChevronRight className="road-header-crumb" aria-hidden="true" />
            {shownCrumb}
          </>
        )}
        <div className="road-header-flags">{flags}</div>
        {file.length > 0 && (
          <div className="road-header-file" data-header-group="file">
            {file.map(render)}
          </div>
        )}
      </div>
      <div className="road-header-strip">
        {STRIP_GROUPS.map((group) => {
          const members = inGroup(group)
          return (
            members.length > 0 && (
              <div key={group} className="road-header-group" data-header-group={group}>
                {members.map(render)}
              </div>
            )
          )
        })}
        {/* The strip's free middle is its message area: a notice, else where the project is saved. */}
        <div className="road-header-message road-workspace-status-row">
          {inGroup('state').map(render)}
          {notice ? <WorkspaceNoticeLine notice={notice} testId={noticeTestId} /> : statusNode(status)}
        </div>
        {(workspace.length > 0 || help) && (
          <div className="road-header-group road-header-group-end" data-header-group="workspace">
            {workspace.map(render)}
            {help}
          </div>
        )}
      </div>
    </header>
  )
}

/** The site's floating phone row: its menu at the start, search and info at the end. */
/**
 * Whether an accessible name holds the caption shown beside it (WCAG 2.5.3, label in name): "Undo
 * road edit" holds "Undo", the icon's "Projects" does not hold "Project library".
 */
export function carriesCaption(name: string, caption: string) {
  const plain = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim()
  return plain(name).includes(plain(caption))
}

const SITE_TOOLBAR = '[data-map-mobile-toolbar="true"]'
const SITE_TOOLBAR_GAP_PX = 6

/**
 * How far the site's floating buttons reach over the header's two ends, so its own buttons stay
 * clear of them: a header sharing the row with the site's menu and search had its More button
 * under the search. A header below that row, or a page without it, gets no inset.
 */
export function useClearOfSiteToolbar(header: RefObject<HTMLElement | null>) {
  const [insets, setInsets] = useState({ start: 0, end: 0 })
  useLayoutEffect(() => {
    const element = header.current
    const toolbar = document.querySelector<HTMLElement>(SITE_TOOLBAR)
    if (!element || !toolbar) return
    const sync = () => {
      const box = element.getBoundingClientRect()
      let start = 0
      let end = 0
      for (const chip of toolbar.querySelectorAll<HTMLElement>('a, button')) {
        const r = chip.getBoundingClientRect()
        if (!r.width || r.bottom <= box.top || r.top >= box.bottom) continue
        if (r.left + r.width / 2 < box.left + box.width / 2)
          start = Math.max(start, Math.ceil(r.right - box.left) + SITE_TOOLBAR_GAP_PX)
        else end = Math.max(end, Math.ceil(box.right - r.left) + SITE_TOOLBAR_GAP_PX)
      }
      setInsets((was) => (was.start === start && was.end === end ? was : { start, end }))
    }
    sync()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync)
    observer?.observe(toolbar)
    observer?.observe(element)
    // The menu button is as wide as the open page's name, so it grows without the bar around it changing.
    for (const chip of toolbar.querySelectorAll('a, button')) observer?.observe(chip)
    window.addEventListener('resize', sync)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', sync)
    }
  }, [header])
  return insets
}

/** One icon row: the brand or the road switcher, the buttons that fit, and More for everything else. */
function PhoneHeader<C extends string, W extends string>({
  title,
  back,
  place,
  heading,
  status,
  notice,
  noticeTestId,
  crumb,
  help,
  projectInfo,
  tools,
  widgets,
  states,
  presentations,
  disabled,
  onCommand,
}: WorkspaceHeaderProps<C, W>) {
  type T = C | W
  const kit = useWorkspaceKit()
  const isWorkspaceCommand = (tool: T): tool is C => isCommandIn(kit.commands, tool)
  const widgetOf = (tool: T) => widgets[tool as W]
  const phoneTools = kit.phoneHeaderTools ?? PHONE_HEADER_TOOLS
  const row = useRef<HTMLDivElement>(null)
  const { width } = useElementSize(row)
  // A workspace always has More for project information and help. Keep the kit's
  // order and reserve that last square even when the site menu shares this row.
  const preferred = phoneTools.filter(
    (tool): tool is T =>
      tools.includes(tool as T) &&
      (isWorkspaceCommand(tool as T) ? !states[tool as C]?.hidden : Boolean(widgetOf(tool as T))),
  )
  const onLine = width ? preferred.slice(0, controlSlots(width, 44, 4) - 1) : preferred
  // The interface switch widget becomes its registry command in the More panel's list.
  const asCommand = (tool: T): T => (tool === 'interfaceSwitch' ? ('chooseInterface' as T) : tool)
  const headerRef = useRef<HTMLElement>(null)
  const clear = useClearOfSiteToolbar(headerRef)
  // A short screen from the tablet width up: the site's bar runs above the header rather than floating over its
  // start, so nothing stands in for the way back and the tool's name, and the line shows them.
  const wide = useMediaQuery('(min-width: 768px)')
  // A tool inside the site: its name, what it has open and where the work stands head the More panel.
  const titled = heading === undefined && title !== undefined
  // (From the tablet width up the line shows the name and place, so the panel keeps only the status.)
  const info =
    projectInfo ??
    (titled && (!wide || typeof status === 'string') && (
      <div className="grid gap-0.5 text-xs">
        {!wide && <span className="font-semibold">{title}</span>}
        {!wide && place && <span className="text-muted-foreground">{place}</span>}
        {typeof status === 'string' && <span className="text-muted-foreground">{status}</span>}
      </div>
    ))
  return (
    <header
      ref={headerRef}
      className="road-workspace-header flex shrink-0 flex-wrap items-center justify-between gap-2"
      data-one-line=""
      style={clear.start || clear.end ? { paddingInlineStart: clear.start, paddingInlineEnd: clear.end } : undefined}
      data-testid="road-workspace-header"
    >
      {titled && wide ? (
        <div className="road-workspace-heading flex min-w-0 flex-1 items-center gap-1">
          {back}
          <h1 className="shrink-0 truncate text-sm font-semibold">{title}</h1>
          {place && (
            <>
              <ChevronRight className="road-header-crumb" aria-hidden="true" />
              <span className="min-w-0 truncate text-sm text-muted-foreground" title={place}>
                {place}
              </span>
            </>
          )}
        </div>
      ) : titled ? (
        <h1 className="sr-only">{title}</h1>
      ) : (
        heading
      )}
      {!titled && crumb}
      {/* Not shown, but still announced. */}
      {status && !titled && <div className="hidden">{status}</div>}
      {/* The header's line has no room for it, so the notice joins the notification stack. */}
      {notice && <WorkspaceNoticeCard notice={notice} testId={noticeTestId} />}
      <div ref={row} className="road-workspace-header-tools flex items-center gap-1">
        {onLine.map((tool) =>
          isWorkspaceCommand(tool) ? (
            <CommandButton
              key={tool}
              id={tool}
              surface="header"
              state={states[tool]}
              disabled={disabled}
              // An icon row at every width: a caption shown from a wide window up (Save & export's) was crushed
              // into the row's square on a short, wide screen. The caption stays the button's name.
              presentation={{ ...presentations[tool], captionFrom: false }}
              onRun={onCommand}
            />
          ) : (
            <Fragment key={tool}>{widgetOf(tool)}</Fragment>
          ),
        )}
        <ToolbarPopover
          label="More workspace commands"
          icon={<Ellipsis className="size-4" />}
          align="end"
          width={280}
          buttonSize="default"
        >
          {(close) => (
            <div className="grid gap-1 p-2">
              {info && <div className="min-w-0 border-b pb-2">{info}</div>}
              {tools
                .filter((tool) => !onLine.includes(tool) && !(info && tool === 'saveState'))
                .map((tool) => {
                  const command = asCommand(tool)
                  const name = presentations[command as C]?.ariaLabel
                  const caption = isWorkspaceCommand(command)
                    ? resolveCommandIn(kit.commands, command, states[command], disabled).label
                    : undefined
                  return isWorkspaceCommand(command) ? (
                    <CommandButton
                      key={tool}
                      id={command}
                      surface="sidebar"
                      state={states[command]}
                      disabled={disabled}
                      // The header's accessible name ("Undo road edit") carries over where it holds the caption
                      // the panel shows; its sizing does not. An icon's shorter name ("Projects" for "Project
                      // library") stays on the icon, or the panel would read out a name it does not show.
                      presentation={name && caption && carriesCaption(name, caption) ? { ariaLabel: name } : undefined}
                      onRun={(id) => {
                        close()
                        onCommand(id)
                      }}
                    />
                  ) : widgetOf(tool) ? (
                    <div key={tool} className="flex items-center gap-2 text-xs">
                      {widgetOf(tool)}
                      {tool === 'history' && <span>Edit history and checkpoints</span>}
                    </div>
                  ) : null
                })}
              {help && (
                <div className="flex items-center gap-2 border-t pt-1 text-xs">
                  {help}
                  <span>Workflow help</span>
                </div>
              )}
            </div>
          )}
        </ToolbarPopover>
      </div>
    </header>
  )
}
