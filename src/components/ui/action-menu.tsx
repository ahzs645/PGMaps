import { Check, MoreHorizontal } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { AnchoredPopover } from '@/components/ui/anchored-popover'
import { cn } from '@/lib/utils'

export type ActionMenuItem =
  | {
      type?: 'action'
      id: string
      label: string
      ariaLabel?: string
      /** A second line under the label: what the action does, or why it is off. Read as the item's description. */
      description?: string
      icon?: ReactNode
      /** Visual sample beside the label, independent of the radio or checkbox indicator. */
      preview?: ReactNode
      /** Draw the icon after the label, for a forward action such as "Next". The shortcut then leads. */
      iconPosition?: 'start' | 'end'
      /**
       * A keyboard shortcut shown as a key beside the label, e.g. `]`. It is announced through
       * `aria-keyshortcuts`, so keep it out of `label` and `ariaLabel`.
       */
      shortcut?: string
      /** The `aria-keyshortcuts` value when the shown `shortcut` is not in its syntax (e.g. "⌘K" → "Meta+K"). */
      keyShortcuts?: string
      /** Two consecutive half-width actions share a row. */
      width?: 'half'
      onSelect: () => void
      disabled?: boolean
      tone?: 'default' | 'danger'
      /** Renders a checkbox (or, with `radio`, a radio) item and marks it when true. */
      checked?: boolean
      radio?: boolean
      /** Keep the menu open after choosing, for toggles. */
      keepOpen?: boolean
    }
  | { type: 'separator'; id: string }
  | { type: 'label'; id: string; label: string }

/**
 * An overflow ("⋯") menu: a trigger button and a list of actions in an anchored
 * popover. Arrow keys, Home and End move between items, Escape closes and returns
 * focus to the trigger. Pass `trigger` to replace the default icon with your own
 * content, for example a column header label.
 */
export function ActionMenu({
  label,
  items,
  trigger,
  triggerClassName,
  align = 'end',
  width = 224,
  openOnContextMenu = false,
  onOpenChange,
}: {
  /** Accessible name of the trigger and the menu, e.g. "Options for Sidewalks". */
  label: string
  items: readonly (ActionMenuItem | false | null | undefined)[]
  trigger?: ReactNode
  triggerClassName?: string
  align?: 'start' | 'end'
  width?: number
  openOnContextMenu?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const menuId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [open, setOpenState] = useState(false)
  const visibleItems = items.filter((item): item is ActionMenuItem => Boolean(item))

  const setOpen = useCallback(
    (next: boolean) => {
      setOpenState(next)
      onOpenChange?.(next)
    },
    [onOpenChange],
  )
  const close = useCallback(() => setOpen(false), [setOpen])

  const focusItem = (direction: 1 | -1 | 'first' | 'last') => {
    const options = [
      ...(panelRef.current?.querySelectorAll<HTMLButtonElement>('[data-menu-item]:not(:disabled)') ?? []),
    ]
    if (options.length === 0) return
    const current = options.indexOf(panelRef.current?.ownerDocument.activeElement as HTMLButtonElement)
    const next =
      direction === 'first'
        ? 0
        : direction === 'last'
          ? options.length - 1
          : (current + direction + options.length) % options.length
    options[next]?.focus()
  }

  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => focusItem('first'))
    return () => cancelAnimationFrame(frame)
  }, [open])

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') focusItem(1)
    else if (event.key === 'ArrowUp') focusItem(-1)
    else if (event.key === 'Home') focusItem('first')
    else if (event.key === 'End') focusItem('last')
    else if (event.key === 'Tab') close()
    else return
    event.preventDefault()
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        title={trigger ? undefined : label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        className={cn(
          trigger
            ? 'min-w-0'
            : 'flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:size-10',
          open && !trigger && 'bg-muted text-foreground',
          triggerClassName,
        )}
        onContextMenu={
          openOnContextMenu
            ? (event) => {
                event.preventDefault()
                event.stopPropagation()
                setOpen(true)
              }
            : undefined
        }
        onClick={(event) => {
          event.stopPropagation()
          setOpen(!open)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault()
            setOpen(true)
          }
        }}
      >
        {trigger ?? <MoreHorizontal className="size-4" aria-hidden="true" />}
      </button>
      <AnchoredPopover
        anchorRef={triggerRef}
        panelRef={panelRef}
        open={open}
        onClose={close}
        align={align}
        width={width}
        className="py-1"
      >
        <div id={menuId} role="menu" aria-label={label} onKeyDown={onMenuKeyDown} className="grid grid-cols-2">
          {visibleItems.map((item) => {
            if (item.type === 'separator')
              return <div key={item.id} role="separator" className="col-span-2 my-1 h-px bg-border" />
            if (item.type === 'label') {
              return (
                <div
                  key={item.id}
                  className="col-span-2 px-3 pb-1 pt-2 text-2xs font-semibold uppercase tracking-wide text-muted-foreground"
                >
                  {item.label}
                </div>
              )
            }
            const checkable = item.checked !== undefined
            const iconAtEnd = !checkable && !!item.icon && item.iconPosition === 'end'
            const menuIcon = item.icon ? (
              <span
                className="flex size-4 shrink-0 items-center justify-center text-muted-foreground"
                aria-hidden="true"
              >
                {item.icon}
              </span>
            ) : null
            const shortcut = item.shortcut ? (
              <kbd
                aria-hidden="true"
                className="shrink-0 rounded-sm border border-border px-1 font-mono text-2xs text-muted-foreground"
              >
                {item.shortcut}
              </kbd>
            ) : null
            return (
              <button
                key={item.id}
                type="button"
                data-menu-item=""
                role={checkable ? (item.radio ? 'menuitemradio' : 'menuitemcheckbox') : 'menuitem'}
                aria-label={item.ariaLabel}
                aria-keyshortcuts={item.keyShortcuts ?? item.shortcut}
                aria-checked={checkable ? item.checked : undefined}
                aria-describedby={item.description ? `${menuId}-${item.id}-description` : undefined}
                disabled={item.disabled}
                className={cn(
                  'flex w-full min-w-0 items-center gap-2.5 px-3 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted disabled:cursor-not-allowed disabled:opacity-50 touch:py-3',
                  item.width === 'half' ? 'gap-2' : 'col-span-2',
                  item.tone === 'danger' && 'text-destructive',
                )}
                onClick={(event) => {
                  event.stopPropagation()
                  item.onSelect()
                  if (!item.keepOpen) {
                    close()
                    triggerRef.current?.focus()
                  }
                }}
              >
                {checkable ? (
                  <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
                    {item.checked && <Check className="size-4" />}
                  </span>
                ) : item.icon && !iconAtEnd ? (
                  menuIcon
                ) : null}
                {iconAtEnd && shortcut}
                {item.description ? (
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{item.label}</span>
                    <span id={`${menuId}-${item.id}-description`} className="block text-xs text-muted-foreground">
                      {item.description}
                    </span>
                  </span>
                ) : (
                  <span className={cn('min-w-0 flex-1 truncate', iconAtEnd && 'text-right')}>{item.label}</span>
                )}
                {item.preview && (
                  <span className="shrink-0" aria-hidden="true">
                    {item.preview}
                  </span>
                )}
                {!iconAtEnd && shortcut}
                {iconAtEnd && menuIcon}
              </button>
            )
          })}
        </div>
      </AnchoredPopover>
    </>
  )
}
