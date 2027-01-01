import { useEffect, useRef, useState, type ComponentPropsWithRef, type MouseEvent, type PointerEvent } from 'react'
import { ChartNoAxesCombined } from 'lucide-react'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { FigureDialog, type FigureAction } from './FigureDialog'

const HOLD_MS = 500
const HOLD_SLOP = 10
/** These keep the browser's own menu: copy, paste, open in a new tab. */
const NATIVE = 'a[href], input, textarea, select, [contenteditable="true"]'

/**
 * A graph whose report figure is on its right-click menu, so the page shows no button for it. Touch opens the menu with
 * a long press; the Menu key or Shift+F10 opens it on a focused graph. A button that shows only while it has the
 * keyboard focus reaches graphs that take none. It is a plain block `div` and takes a `div`'s props.
 */
export function FigureMenu({
  label = 'Report figure',
  build,
  fileName,
  fr,
  disabled = false,
  className,
  children,
  ...props
}: FigureAction & { disabled?: boolean } & ComponentPropsWithRef<'div'>) {
  const [at, setAt] = useState<{ x: number; y: number; trigger?: HTMLElement | SVGElement } | null>(null)
  const [open, setOpen] = useState(false)
  const hold = useRef<{ x: number; y: number; timer: number } | null>(null)
  const held = useRef(false)
  const chosen = useRef(false)

  const release = () => {
    if (hold.current) window.clearTimeout(hold.current.timer)
    hold.current = null
  }
  useEffect(() => release, [])

  function show(x: number, y: number, trigger?: HTMLElement | SVGElement) {
    release()
    chosen.current = false
    setAt({ x, y, trigger })
  }
  function onContextMenu(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement | SVGElement
    // A mark's own right-click, or a graph inside this one, comes first.
    if (event.defaultPrevented || target.closest(NATIVE)) return
    event.preventDefault()
    event.stopPropagation()
    if (at && held.current) return // the long press already opened it
    // A virtual anchor has no trigger for Escape to return to. Keep the focused mark.
    const trigger = target.matches(':focus-visible') ? target : undefined
    // The Menu key gives no pointer position in some browsers.
    const box = event.currentTarget.getBoundingClientRect()
    if (event.clientX || event.clientY) show(event.clientX, event.clientY, trigger)
    else show(box.left + box.width / 2, box.top + box.height / 2, trigger)
  }
  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    held.current = false
    release()
    if (event.pointerType !== 'touch' || !event.isPrimary || (event.target as Element).closest(NATIVE)) return
    const { clientX: x, clientY: y } = event
    hold.current = {
      x,
      y,
      // iOS sends no `contextmenu` for a long press.
      timer: window.setTimeout(() => {
        held.current = true
        show(x, y)
      }, HOLD_MS),
    }
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const from = hold.current
    if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > HOLD_SLOP) release()
  }

  return (
    <div
      {...props}
      data-figure-menu={disabled ? undefined : label}
      className={cn('relative min-w-0', !disabled && 'touch:select-none', className)}
      {...(disabled
        ? {}
        : {
            onContextMenu,
            onPointerDownCapture: onPointerDown,
            onPointerMoveCapture: onPointerMove,
            onPointerUpCapture: release,
            onPointerCancelCapture: release,
            onClickCapture: (event: MouseEvent) => {
              // The end of a long press is not a click on the mark under it.
              if (!held.current) return
              held.current = false
              event.preventDefault()
              event.stopPropagation()
            },
          })}
    >
      {children}
      {!disabled && (
        <button
          type="button"
          className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:bottom-1 focus-visible:right-1 focus-visible:z-10 focus-visible:rounded-md focus-visible:border focus-visible:border-foreground/40 focus-visible:bg-popover focus-visible:px-2 focus-visible:py-1 focus-visible:text-xs focus-visible:text-popover-foreground focus-visible:outline-none"
          onClick={() => setOpen(true)}
        >
          {label}
        </button>
      )}
      {at && (
        <Popover open onOpenChange={() => setAt(null)}>
          <PopoverAnchor virtualRef={{ current: { getBoundingClientRect: () => new DOMRect(at.x, at.y, 0, 0) } }} />
          <PopoverContent
            role="menu"
            aria-label="Graph"
            sideOffset={2}
            className="p-1"
            onContextMenu={(event) => event.preventDefault()}
            onEscapeKeyDown={() => at.trigger?.focus()}
            onFocusOutside={(event) => {
              // Lifting the finger after a long press puts the focus on the graph.
              if (held.current) event.preventDefault()
            }}
            onCloseAutoFocus={(event) => {
              // The dialog takes the focus from here.
              if (chosen.current) event.preventDefault()
            }}
          >
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent touch:min-h-10"
              onClick={() => {
                chosen.current = true
                // Let the dialog remember the graph as its opener before the menu disappears.
                at.trigger?.focus()
                setAt(null)
                setOpen(true)
              }}
            >
              <ChartNoAxesCombined className="size-3.5 text-muted-foreground" aria-hidden="true" />
              {label}
            </button>
          </PopoverContent>
        </Popover>
      )}
      {open && <FigureDialog label={label} build={build} fileName={fileName} fr={fr} onClose={() => setOpen(false)} />}
    </div>
  )
}
