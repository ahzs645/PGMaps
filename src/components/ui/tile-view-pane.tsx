import { useRef, type ReactNode } from 'react'
import { useElementSize } from '@/hooks/useElementSize'
import { useSizeFold } from '@/hooks/useSizeFold'
import { SegmentedControl } from './segmented-control'
import { AppSelect } from './select'
import { TilePane } from './tiled-workspace'

/** One of the views a pane can show. */
export interface TileView<V extends string = string> {
  value: V
  /** The view's word in the pane's title bar, "Monthly". */
  label: string
  /** The pane's name while it shows this view, "Monthly gas production". */
  title: string
  /** A few muted words beside the choices: the unit, a date. */
  aside?: string
  help?: ReactNode
  content: ReactNode
}

// A small segmented control's own size: 12 px letters, each option's padding, and the track.
const LETTER_PX = 6.2
const OPTION_PX = 17
/** The pane's padding, its full screen button and the gaps between. */
const FRAME_PX = 68
const HELP_PX = 36

/**
 * One pane for several related views, so a dense screen keeps each readable: the choices sit in the
 * title bar as a segmented control, or as a dropdown where the pane is too narrow for them. With one
 * view it is a plain `TilePane`. Keep the choice with `useTileView`.
 */
export function TileViewPane<V extends string>({
  views,
  value,
  onChange,
  label,
  actions,
  className,
}: {
  views: readonly TileView<V>[]
  value: V
  onChange: (value: V) => void
  /** Names the choice for assistive technology, "Gas chart". */
  label: string
  actions?: ReactNode
  className?: string
}) {
  const frame = useRef<HTMLDivElement>(null)
  const { width } = useElementSize(frame)
  const shown = views.find((view) => view.value === value) ?? views[0]
  // The widest any view needs, so picking one does not swap the control itself.
  const needed =
    FRAME_PX +
    views.reduce((sum, view) => sum + view.label.length * LETTER_PX + OPTION_PX, 0) +
    Math.max(...views.map((view) => (view.aside?.length ?? 0) * LETTER_PX + (view.help ? HELP_PX : 0)))
  const narrow = useSizeFold(width, { foldBelow: needed, unfoldFrom: needed + 24 })
  return (
    <div ref={frame} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <TilePane
        title={shown.title}
        aside={shown.aside}
        help={shown.help}
        actions={actions}
        className={className}
        heading={
          views.length < 2 ? undefined : narrow ? (
            <AppSelect
              value={shown.value}
              onValueChange={(next) => onChange(next as V)}
              options={views.map((view) => ({ value: view.value, label: view.label }))}
              triggerAriaLabel={label}
              className="min-w-0"
              triggerClassName="h-7 gap-1 rounded-md px-2 text-xs"
            />
          ) : (
            <SegmentedControl
              label={label}
              size="sm"
              fullWidth={false}
              value={shown.value}
              onChange={onChange}
              options={views.map((view) => ({ value: view.value, label: view.label, title: view.title }))}
            />
          )
        }
      >
        {() => shown.content}
      </TilePane>
    </div>
  )
}
