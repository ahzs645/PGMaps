import { X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AnchoredPopover } from '@/components/ui/anchored-popover'
import { Button, iconButtonSize, type ButtonProps } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * An icon button that opens a small panel of form controls, so a narrow toolbar stays on one row
 * however wide its pane is. `count` shows how many of the panel's settings are active; focus moves
 * to the panel's `[data-autofocus]` control, else its first one, and Escape returns it to the button.
 * Mark one when the first control is an (i) help button, whose bubble would open over the panel.
 * Pass `children` as a function to close the panel from a control, such as one that starts work
 * elsewhere on the page. Pass `open` and `onOpenChange` when the page also opens the panel itself.
 */
export function ToolbarPopover({
  label,
  icon,
  count = 0,
  align = 'start',
  width = 224,
  variant = 'outline',
  buttonSize = 'xs',
  touchSize,
  buttonClassName,
  caption,
  open: openProp,
  onOpenChange,
  children,
}: {
  /** Accessible name and tooltip of the button, and the name of the panel. */
  label: string
  icon: ReactNode
  count?: number
  align?: 'start' | 'end'
  width?: number
  /** Match the surrounding controls, with a square button when the caption is absent. */
  buttonSize?: keyof typeof iconButtonSize
  touchSize?: ButtonProps['touchSize']
  variant?: 'outline' | 'ghost'
  buttonClassName?: string
  /** Text beside the icon, where the button has room for its name (a ribbon group); icon only when absent. */
  caption?: ReactNode
  /** Controlled open state, for a panel the page also opens from elsewhere; uncontrolled when absent. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  children: ReactNode | ((close: () => void) => ReactNode)
}) {
  const anchor = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [ownOpen, setOwnOpen] = useState(false)
  const open = openProp ?? ownOpen
  const [container, setContainer] = useState<Element | null>(null)
  const close = useCallback(() => {
    setOwnOpen(false)
    onOpenChange?.(false)
  }, [onOpenChange])
  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() =>
      (
        panel.current?.querySelector<HTMLElement>('[data-autofocus]:not([disabled])') ??
        panel.current?.querySelector<HTMLElement>('input, select, textarea, button')
      )?.focus({ preventScroll: true }),
    )
    return () => cancelAnimationFrame(frame)
  }, [open])
  return (
    <>
      <Button
        ref={anchor}
        type="button"
        size={caption ? buttonSize : iconButtonSize[buttonSize]}
        touchSize={touchSize}
        variant={variant}
        className={cn('relative shrink-0', caption && 'gap-1.5 px-1.5', buttonClassName)}
        aria-label={count ? `${label}, ${count} active` : label}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={label}
        onClick={() => {
          // An expanded panel stacks above the popover's level and keeps Tab inside itself.
          setContainer(anchor.current?.closest('[data-fullscreen]') ?? null)
          setOwnOpen(!open)
          onOpenChange?.(!open)
        }}
      >
        {icon}
        {caption}
        {count > 0 && (
          <span
            aria-hidden="true"
            className="absolute -right-1 -top-1 flex size-3.5 items-center justify-center rounded-full bg-primary text-3xs font-medium leading-none text-primary-foreground"
          >
            {count}
          </span>
        )}
      </Button>
      <AnchoredPopover
        anchorRef={anchor}
        panelRef={panel}
        container={container}
        open={open}
        onClose={close}
        align={align}
        width={width}
        role="dialog"
        ariaLabel={label}
      >
        {typeof children === 'function' ? children(close) : children}
      </AnchoredPopover>
    </>
  )
}

/** A setting in force, shown beside its toolbar button; pressing it clears that setting. */
export function ActiveFilterChip({
  label,
  clearLabel,
  onClear,
  className,
}: {
  label: string
  clearLabel: string
  onClear: () => void
  className?: string
}) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex h-6 max-w-40 shrink-0 items-center gap-1 rounded-full border bg-muted/50 pl-2 pr-1 text-2xs tabular-nums hover:bg-muted',
        className,
      )}
      aria-label={clearLabel}
      title={clearLabel}
      onClick={onClear}
    >
      <span className="min-w-0 truncate">{label}</span>
      <X className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
    </button>
  )
}
