import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { MoreHorizontal, type LucideIcon } from 'lucide-react'
import { useElementSize } from '@/hooks/useElementSize'
import { cn } from '@/lib/utils'
import { ActionMenu, type ActionMenuItem } from './action-menu'
import { Button, buttonVariants, iconButtonSize, type ButtonProps } from './button'
import type { FileButtonProps } from './file-button'
import { takeInputFiles } from './picked-files'
import { toolbarLayout, type ToolbarLayout, type ToolbarPriority } from './toolbarLayout'

export type ToolbarAction = ToolbarPriority & {
  label: string
  ariaLabel?: string
  testId?: string
  icon: LucideIcon
  title?: string
  /** Use a square even at full width, e.g. Undo. */
  iconOnly?: boolean
  expanded?: boolean
  controls?: string
  variant?: ButtonProps['variant']
  disabled?: boolean
  pressed?: boolean
} & (
    | { onSelect: () => void }
    | { to: string; current?: boolean }
    | { file: Pick<FileButtonProps, 'label' | 'accept' | 'onFiles'> }
    | { items: ActionMenuItem[]; menuOrder?: never }
  )

const touchTarget = 'touch:min-h-11 touch:min-w-11'
const square = 'aspect-square shrink-0 p-0'
export type ToolbarActions = readonly (ToolbarAction | false | null | undefined)[]

/** Measure unabridged labels independently of which actions are currently in More. */
export function ResponsiveToolbar({
  label,
  moreLabel,
  actions,
  status,
  className,
  size = 'sm',
  tight = false,
  ...attributes
}: {
  label: string
  moreLabel: string
  actions: ToolbarActions
  status?: ReactNode
  className?: string
  size?: 'field' | 'sm' | 'default'
  tight?: boolean
}) {
  const target = cn(touchTarget, size !== 'field' && 'max-md:min-h-11 max-md:min-w-11')
  const gap = tight ? 'gap-x-1' : 'gap-x-2'
  const row = useRef<HTMLDivElement>(null)
  const samples = useRef<HTMLDivElement>(null)
  const inputs = useRef(new Map<string, HTMLInputElement>())
  const available = useElementSize(row).width
  const measured = useElementSize(samples)
  const [layout, setLayout] = useState<ToolbarLayout>({})
  const visible = actions.filter((a): a is ToolbarAction => Boolean(a))

  useLayoutEffect(() => {
    const strip = samples.current
    if (!strip || !available || !measured.height) return
    const widths = Array.from(strip.children, (sample) => sample.getBoundingClientRect().width)
    const next = toolbarLayout(
      visible,
      widths,
      available,
      measured.height,
      parseFloat(getComputedStyle(strip).columnGap),
    )
    if (visible.some(({ id }) => next[id] !== layout[id]) || Object.keys(next).length !== Object.keys(layout).length)
      setLayout(next)
  }, [available, measured, visible, layout])

  function run(action: ToolbarAction) {
    if ('file' in action) inputs.current.get(action.id)?.click()
    else if ('onSelect' in action) action.onSelect()
  }

  const overflow = visible.filter(({ id }) => layout[id] === 'menu')
  const more = cn(buttonVariants({ variant: 'outline', size }), square, target)

  return (
    <div
      {...attributes}
      ref={row}
      data-responsive-toolbar=""
      role="group"
      aria-label={label}
      className={cn('relative flex flex-wrap items-center gap-y-1', gap, className)}
    >
      <div aria-hidden="true" className="invisible pointer-events-none absolute inset-0 overflow-hidden">
        <div ref={samples} className={cn('flex w-max', gap)}>
          {visible.map((action) => (
            <span
              key={action.id}
              data-label={action.label}
              className={cn(
                buttonVariants({ variant: action.variant ?? 'outline', size }),
                target,
                action.iconOnly ? square : 'after:content-[attr(data-label)]',
              )}
            >
              <span className="size-4" />
            </span>
          ))}
        </div>
      </div>
      {visible.map((action) => {
        if (!('file' in action)) return null
        const { id, file } = action
        return (
          <input
            key={id}
            ref={(input) => {
              if (input) inputs.current.set(id, input)
              else inputs.current.delete(id)
            }}
            type="file"
            className="hidden"
            aria-label={file.label}
            accept={file.accept}
            disabled={action.disabled}
            onChange={(event) => {
              const files = takeInputFiles(event.target)
              if (files.length) file.onFiles(files)
            }}
          />
        )
      })}
      {visible.map((action) => {
        const { id, label: caption, ariaLabel = caption, icon: Icon, variant = 'outline' } = action
        if (layout[id] === 'menu') return null
        const compact = action.iconOnly || layout[id] === 'icon'
        const content = (
          <>
            <Icon className="size-4" aria-hidden="true" />
            {!compact && caption}
          </>
        )
        if ('items' in action)
          return (
            <ActionMenu
              key={id}
              label={ariaLabel}
              items={action.items}
              trigger={content}
              triggerTitle={compact ? ariaLabel : undefined}
              triggerClassName={cn(buttonVariants({ variant, size }), target, compact && square)}
            />
          )
        const link = 'to' in action && !action.disabled
        return (
          <Button
            key={id}
            variant={variant}
            size={compact ? iconButtonSize[size] : size}
            aria-label={ariaLabel}
            data-testid={action.testId}
            title={action.title ?? (compact ? ariaLabel : undefined)}
            aria-expanded={action.expanded}
            aria-controls={action.controls}
            className={cn(target, variant === 'outline' && 'aria-pressed:border-primary aria-pressed:bg-accent')}
            {...(link
              ? { asChild: true }
              : {
                  type: 'button',
                  'aria-pressed': action.pressed,
                  disabled: action.disabled,
                  onClick: () => run(action),
                })}
          >
            {link ? (
              <Link to={action.to} aria-current={action.current ? 'page' : undefined}>
                {content}
              </Link>
            ) : (
              content
            )}
          </Button>
        )
      })}
      {overflow.length > 0 && (
        <ActionMenu
          label={moreLabel}
          trigger={<MoreHorizontal aria-hidden="true" />}
          triggerTitle={moreLabel}
          triggerClassName={more}
          items={overflow.map((action) => ({
            id: action.id,
            label: action.label,
            ariaLabel: action.ariaLabel,
            icon: <action.icon aria-hidden="true" />,
            to: 'to' in action ? action.to : undefined,
            checked: action.pressed,
            disabled: action.disabled,
            onSelect: () => run(action),
          }))}
        />
      )}
      {status && (
        <span className="min-w-0 max-w-full text-xs text-muted-foreground tabular-nums [overflow-wrap:anywhere]">
          {status}
        </span>
      )}
    </div>
  )
}
