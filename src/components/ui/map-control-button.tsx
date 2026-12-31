import type { ReactNode, Ref } from 'react'
import { cn } from '@/lib/utils'

/**
 * A stack of map icon buttons in one box, drawn as the toolkit draws its own groups in `MapControls`. It needs no map, so
 * a picture drawn some other way (a three.js scene, a canvas) has the same buttons: put the groups in `MapControlStack`.
 */
export function MapControlGroup({
  label,
  className,
  children,
}: {
  /** Names the group, where more than one stands together. */
  label?: string
  className?: string
  children: ReactNode
}) {
  return (
    <div
      role={label ? 'group' : undefined}
      aria-label={label}
      className={cn(
        'flex flex-col overflow-hidden rounded-md border border-border bg-background shadow-sm [&>button:not(:last-child)]:border-b [&>button:not(:last-child)]:border-border',
        className,
      )}
    >
      {children}
    </div>
  )
}

/** Where a picture's control groups stand: down its right edge, as `MapControls` puts them on a map. */
export function MapControlStack({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <div
      role="group"
      aria-label={label}
      data-map-chrome=""
      className={cn('absolute right-2 top-2 z-10 flex flex-col gap-1.5', className)}
    >
      {children}
    </div>
  )
}

type ButtonProps = {
  /** The accessible name, and the tooltip unless `title` says more. */
  label: string
  title?: string
  pressed?: boolean
  expanded?: boolean
  disabled?: boolean
  onClick: () => void
  testId?: string
  ref?: Ref<HTMLButtonElement>
  children: ReactNode
}

/** One icon button of a `MapControlGroup`. */
export function MapControlItem({
  label,
  title = label,
  pressed,
  expanded,
  disabled,
  onClick,
  testId,
  ref,
  children,
}: ButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      className="flex size-11 items-center justify-center text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50 aria-expanded:bg-accent aria-pressed:bg-accent dark:hover:bg-accent/40 workspace-desktop:size-8 touch:!size-11"
      aria-label={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      title={title}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
    >
      {children}
    </button>
  )
}

/**
 * One more button in a map's control stack (`MapControls`): the LiDAR maps' *Layers* and *Save map image*, the block
 * planner's *Layers*. `pressed` marks a button that opens a pane while it is open.
 */
export function MapControlButton(props: ButtonProps) {
  return (
    <MapControlGroup>
      <MapControlItem {...props} />
    </MapControlGroup>
  )
}
