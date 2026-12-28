import { pressIsInside } from '@/components/ui/dismiss-layer'
import { createContext, useCallback, useContext, useId, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useElementSize } from '@/hooks/useElementSize'
import { useSizeFold } from '@/hooks/useSizeFold'
import { PanelCorner } from '@/components/ui/panel-corner'
import { ResizableSplit, SPLIT_SEPARATOR_PX } from '@/components/ui/resizable-split'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import './ribbonTaskPane.css'

export const RibbonPaneHost = createContext<{
  slot: HTMLDivElement | null
  docked: boolean
  resizeKey?: string
  onDockChange: (docked: boolean) => void
} | null>(null)
const owners = new WeakMap<HTMLElement, () => void>()

// The split spans both columns, even with the panel hidden. A guide or a map sidebar
// can leave less room here than the width of the window suggests.
const MIN_VIEW = 400
const MIN_TASK = 320
const MIN_COLUMNS = MIN_VIEW + SPLIT_SEPARATOR_PX + MIN_TASK
const TASK_FOLD = { foldBelow: MIN_COLUMNS, unfoldFrom: MIN_COLUMNS + 8 }

/** Fold secondary views according to the space left after docking or dragging the divider. */
export function useNarrowTaskViews(slot: HTMLElement | null, docked: boolean) {
  const views = docked ? slot?.closest('[data-task-columns]')?.querySelector(':scope > [data-pane="road-views"]') : null
  const { width } = useElementSize(views)
  const narrow = useSizeFold(width, { foldBelow: 660, unfoldFrom: 680 })
  return docked && narrow
}

export function RibbonPaneColumns({
  docked,
  storageKey,
  slotRef,
  viewsLabel = 'workspace views',
  children,
}: {
  docked: boolean
  storageKey: string
  slotRef: Ref<HTMLDivElement>
  /** Names the views in the divider's label, "Resize road views and task panel". */
  viewsLabel?: string
  children: ReactNode
}) {
  return (
    <ResizableSplit
      direction="row"
      splitQuery="(min-width: 0px)"
      storageKey={storageKey}
      constrainPair
      data-task-columns=""
      className="flex-1"
      panes={[
        // The id names the views' stored width; it stays 'road-views' so earlier road sizes still read.
        { id: 'road-views', label: viewsLabel, size: 0.73, min: MIN_VIEW, content: children },
        {
          id: 'task-column',
          label: 'task panel',
          hidden: !docked,
          size: 0.27,
          min: MIN_TASK,
          max: 560,
          content: <div className="flex min-h-0 min-w-0 flex-1" ref={slotRef} />,
        },
      ]}
    />
  )
}

export function restorePaneFocus(target: HTMLElement | null) {
  requestAnimationFrame(() => {
    const active = document.activeElement
    const canRestore = !active || active === document.body || active.hasAttribute('data-radix-focus-guard')
    if (canRestore && target?.isConnected) target.focus({ preventScroll: true })
  })
}

/**
 * Keep settings beside the working view whenever both fit. In less space the toolkit
 * anchors the same content to the right edge or, on a phone, the bottom edge.
 */
export function RibbonTaskPane({
  title,
  context,
  subtitle,
  footer,
  actions,
  onClose,
  initialFocusRef,
  returnFocusRef,
  focusKey,
  children,
}: {
  title: string
  context?: string
  subtitle?: string
  footer?: ReactNode
  /** Icon buttons in the title bar, before Close: what acts on the whole pane (the Layers pane's *Hide all*). */
  actions?: ReactNode
  onClose: () => void
  initialFocusRef?: ReadonlyRef<HTMLElement>
  returnFocusRef?: ReadonlyRef<HTMLElement>
  focusKey?: string
  children: ReactNode
}) {
  const placement = useContext(RibbonPaneHost)
  const host = placement?.slot
  const docked = placement?.docked
  const onDockChange = placement?.onDockChange
  const { width } = useElementSize(host?.closest('[data-task-columns]'))
  const wide = !useSizeFold(width, TASK_FOLD, true)
  const heading = useId()
  const closeButton = useRef<HTMLButtonElement>(null)
  const opener = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null)
  const currentClose = useRef(onClose)
  useLayoutEffect(() => {
    currentClose.current = onClose
  }, [onClose])
  useLayoutEffect(() => {
    if (!host) return
    const close = () => currentClose.current()
    owners.get(host)?.()
    owners.set(host, close)
    onDockChange?.(wide)
    return () => {
      if (owners.get(host) === close) {
        owners.delete(host)
        onDockChange?.(false)
      }
    }
  }, [host, onDockChange, wide])

  const focusPane = useCallback(() => {
    ;(initialFocusRef?.current ?? closeButton.current)?.focus({ preventScroll: true })
  }, [initialFocusRef])
  useLayoutEffect(() => {
    // A pane that came with the page leaves the focus where the page put it.
    if (host && wide && docked && opener.current !== document.body) focusPane()
  }, [host, wide, docked, focusKey, focusPane])
  function dismiss() {
    // Commit an in-progress field before its editor unmounts.
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
    const previous = returnFocusRef?.current ?? opener.current
    onClose()
    restorePaneFocus(previous)
  }
  // Wait for the pre-paint measurement before mounting a modal and moving focus.
  if (!host || !width) return null
  const header = (
    <header className="lp-task-heading">
      <div>
        {context && <span>{context}</span>}
        {wide ? <h2 id={heading}>{title}</h2> : <DialogTitle>{title}</DialogTitle>}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {actions}
        <Button
          ref={closeButton}
          type="button"
          size="icon"
          variant="ghost"
          className="shrink-0 text-muted-foreground"
          aria-label={`Close ${title}`}
          title="Close task pane"
          onClick={dismiss}
        >
          <X size={17} aria-hidden="true" />
        </Button>
      </div>
    </header>
  )
  const content = (
    <>
      {header}
      <div className="lp-task-content" data-map-sidebar-scroll="true">
        {subtitle && <p className="lp-task-description">{subtitle}</p>}
        {children}
      </div>
      {footer && <footer className="lp-task-footer">{footer}</footer>}
      {wide && placement?.resizeKey && <PanelCorner label="settings panel" storageKey={placement.resizeKey} />}
    </>
  )
  if (wide)
    return createPortal(
      <aside
        className="lp-task-pane"
        aria-labelledby={heading}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.defaultPrevented && event.currentTarget.contains(event.target as Node)) {
            event.stopPropagation()
            dismiss()
          }
        }}
      >
        {content}
      </aside>,
      host,
    )
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) dismiss()
      }}
    >
      <DialogContent
        elevated
        variant="sheet"
        sheetWide="end"
        showClose={false}
        aria-modal="true"
        aria-describedby={undefined}
        portalContainer={host.closest<HTMLElement>('.lp-workspace')}
        className="lp-task-sheet"
        overlayClassName="lp-task-backdrop"
        onCloseAutoFocus={(event) => event.preventDefault()}
        // A finger picking from a menu opened in this pane is told apart only once the menu has gone.
        onInteractOutside={(event) => {
          if (pressIsInside(event.detail.originalEvent as PointerEvent, [])) event.preventDefault()
        }}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          focusPane()
        }}
      >
        {content}
      </DialogContent>
    </Dialog>
  )
}
