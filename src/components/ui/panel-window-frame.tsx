import { useCallback, useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { usePanelWindow } from '@pgmaps/geo-toolkit/ui/panel-window'
import { PanelWindowButton } from '@pgmaps/geo-toolkit/ui/panel-window-button'
import { PanelPortalProvider } from '@pgmaps/geo-toolkit/ui/panel-portal'
import { usePanelWindowRegistration } from '@pgmaps/geo-toolkit/ui/panel-window-workspace'
import type { PanelWindowLayout } from '@pgmaps/geo-toolkit/ui/panel-window-layout'

/**
 * A pane with a heading of its own (a `MetricSummary`, say) that opens in another window or tab
 * like a `FullscreenPanel detachable`: the toolkit's `usePanelWindow` and `PanelWindowButton`, with
 * the pane portalled into the child document and registered with the nearest `TiledWorkspace`, which
 * gives its slot to the other panes. `children` gets the control for the pane's heading (the chooser,
 * or *Return to workspace* while it is out) and whether it is out. The pane remounts on the move, so
 * keep its state above it. A pane that is out when `unavailable` is set comes back.
 */
export function PanelWindowFrame({
  title,
  note,
  unavailable,
  className,
  children,
}: {
  title: string
  note?: string
  unavailable?: string
  className?: string
  children: (control: ReactNode, detached: boolean) => ReactNode
}) {
  const panelWindow = usePanelWindow(title)
  const ref = useRef<HTMLDivElement>(null)
  const openWindow = panelWindow.open
  const openSaved = useCallback(
    (placement: PanelWindowLayout) => {
      if (ref.current) openWindow(placement.mode, ref.current, placement)
    },
    [openWindow],
  )
  const managed = usePanelWindowRegistration({
    title,
    detached: panelWindow.detached,
    focus: panelWindow.focus,
    restore: panelWindow.close,
    open: unavailable ? undefined : openSaved,
    mode: panelWindow.mode,
    snapshot: panelWindow.snapshot,
    error: panelWindow.error,
    place: panelWindow.place,
  })
  const returnPanel = panelWindow.close
  useEffect(() => {
    if (unavailable && panelWindow.detached) returnPanel()
  }, [unavailable, panelWindow.detached, returnPanel])
  const control = panelWindow.detached ? (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="size-8 px-0"
      aria-label={`Return ${title} to workspace`}
      title="Return to workspace"
      onClick={panelWindow.close}
    >
      <Undo2 className="size-4" aria-hidden="true" />
    </Button>
  ) : (
    <PanelWindowButton
      title={title}
      note={note}
      unavailable={unavailable}
      onOpen={(mode) => {
        if (ref.current) panelWindow.open(mode, ref.current)
      }}
    />
  )
  const pane = (
    <div
      ref={ref}
      data-detached-panel={panelWindow.detached || undefined}
      className={cn('flex min-h-0 min-w-0 flex-1 flex-col', panelWindow.detached && 'h-full w-full p-2', className)}
    >
      {panelWindow.error && (
        <p role="alert" className="mb-1 text-xs text-destructive">
          {panelWindow.error}
        </p>
      )}
      {children(control, panelWindow.detached)}
    </div>
  )
  return (
    <>
      {panelWindow.container
        ? !managed && (
            <div role="group" aria-label={`${title} · detached`} className="flex items-center gap-2 p-2 text-xs">
              <span className="font-medium">{title} · detached</span>
              <Button type="button" variant="outline" size="sm" onClick={panelWindow.focus}>
                Show panel
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={panelWindow.close}>
                Return to workspace
              </Button>
            </div>
          )
        : pane}
      {panelWindow.container &&
        createPortal(
          <PanelPortalProvider value={panelWindow.container}>{pane}</PanelPortalProvider>,
          panelWindow.container,
        )}
    </>
  )
}
