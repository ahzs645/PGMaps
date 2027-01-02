import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { ActionMenu, type ActionMenuItem } from '@/components/ui/action-menu'
import { cn } from '@/lib/utils'

export const control =
  'flex h-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-md px-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-1 touch:h-10 [@container(min-width:47rem)]:px-2.5'
export const tone = (active = false) =>
  active ? 'bg-teal-700 text-white hover:bg-teal-800 hover:text-white' : 'hover:bg-muted aria-expanded:bg-muted'

export function Menu({
  label,
  children,
  items,
  active,
  end,
  className,
  onOpenChange,
}: {
  label: string
  children?: ReactNode
  items: ActionMenuItem[]
  active?: boolean
  end?: boolean
  className?: string
  onOpenChange?: (open: boolean) => void
}) {
  return (
    <ActionMenu
      label={label}
      align={end ? 'end' : 'start'}
      width={284}
      items={items}
      onOpenChange={onOpenChange}
      triggerClassName={cn(control, tone(active), className)}
      trigger={
        <>
          {children ?? label}
          <ChevronDown className="size-3.5 shrink-0 opacity-75" aria-hidden />
        </>
      }
    />
  )
}
