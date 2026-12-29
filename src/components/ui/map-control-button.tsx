import type { ReactNode } from 'react'

/**
 * One more button in a map's control stack (`MapControls`), drawn as the toolkit draws its own groups: the LiDAR maps'
 * *Layers* and *Save map image*, the block planner's *Layers*. `pressed` marks a button that opens a pane while it is open.
 */
export function MapControlButton({
  label,
  pressed,
  disabled,
  onClick,
  testId,
  children,
}: {
  /** The accessible name and tooltip. */
  label: string
  pressed?: boolean
  disabled?: boolean
  onClick: () => void
  testId?: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col overflow-hidden rounded-md border border-border bg-background shadow-sm">
      <button
        type="button"
        className="flex size-11 items-center justify-center transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50 aria-pressed:bg-accent dark:hover:bg-accent/40 workspace-desktop:size-8 touch:!size-11"
        aria-label={label}
        aria-pressed={pressed}
        title={label}
        disabled={disabled}
        onClick={onClick}
        data-testid={testId}
      >
        {children}
      </button>
    </div>
  )
}
